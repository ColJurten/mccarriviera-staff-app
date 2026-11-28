// Explicit browser integration suite; pnpm check remains service/browser/network free.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { serve } from '../src/serve.js';
import { outputPath, saveJson, hash } from '../src/common.js';
await mkdir(outputPath('output/browser'), { recursive: true });
const out = await mkdtemp(join(outputPath('output/browser'), 'run-'));
const server = await serve(out, 0);
const address = server.address();
if (!address || typeof address === 'string') throw new Error('No listener');
const browser = await chromium.launch();
const results: {
  width: number;
  deviceScaleFactor: number;
  file: string;
  mouseFile: string | undefined;
  touch: boolean;
  mouse: boolean;
  resize: boolean;
  requests: number;
}[] = [];
try {
  for (const width of [1440, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      deviceScaleFactor: 2,
      hasTouch: true,
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${address.port}`);
    const canvas = page.locator('#pad');
    await canvas.waitFor();
    const box = await canvas.boundingBox();
    assert(box);
    await page.mouse.move(box.x + box.width * 0.1, box.y + 60);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8, box.y + 180, { steps: 12 });
    await page.mouse.up();
    assert.equal(await page.locator('#confirm').isEnabled(), true);
    await page.locator('#clear').click();
    assert.equal(await page.locator('#confirm').isEnabled(), false);
    const session = await context.newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: box.x + box.width * 0.1, y: box.y + 60 }],
    });
    for (let i = 1; i <= 8; i++)
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [
          { x: box.x + box.width * (0.1 + i * 0.08), y: box.y + 60 + i * 12 },
        ],
      });
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
    const pngBefore = await canvas.evaluate((el: HTMLCanvasElement) =>
      el.toDataURL(),
    );
    await page.setViewportSize({
      width: width === 1440 ? 900 : 430,
      height: 900,
    });
    await page.waitForTimeout(100);
    assert.notEqual(
      await canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL()),
      pngBefore,
    );
    const before = (await readdir(out)).filter((f) =>
      f.endsWith('.json'),
    ).length;
    const request = page.waitForRequest((r) => r.url().endsWith('/capture'));
    await page.locator('#confirm').dblclick({ force: true });
    const payload = (await request).postDataJSON();
    await page.getByRole('status').filter({ hasText: 'enregistrée' }).waitFor();
    const files = (await readdir(out)).filter((f) => f.endsWith('.json'));
    assert.equal(files.length, before + 1);
    const id = files.find(
      (f) => !results.some((r) => r.file === f || r.mouseFile === f),
    );
    assert(id);
    const record = JSON.parse(await readFile(join(out, id), 'utf8'));
    assert.equal(record.strokes[0].pointerType, 'touch');
    assert(record.strokes[0].points.length >= 8);
    assert(Math.abs(record.strokes[0].points[0].x - 0.1) < 0.02);
    assert.equal(record.coordinateSpace, 'normalized-top-left');
    assert.deepEqual(record.strokes, payload.strokes);
    const png = await readFile(join(out, id.replace('.json', '.png')));
    assert.equal(hash(png), record.pngSha256);
    const dimensions = await canvas.evaluate((el: HTMLCanvasElement) => ({
      width: el.width,
      height: el.height,
    }));
    assert.equal(record.width, dimensions.width);
    // Mouse/trackpad both use pointerType mouse. Touch event synthesis does not prove physical hardware usability.
    await page.locator('#clear').click();
    const newBox = await canvas.boundingBox();
    assert(newBox);
    await page.mouse.move(newBox.x + 20, newBox.y + 30);
    await page.mouse.down();
    await page.mouse.move(newBox.x + 120, newBox.y + 140, { steps: 5 });
    await page.mouse.up();
    await page.locator('#confirm').click();
    await page.getByRole('status').filter({ hasText: 'enregistrée' }).waitFor();
    const mouseFiles = (await readdir(out)).filter(
      (f) => f.endsWith('.json') && !files.includes(f),
    );
    assert.equal(mouseFiles.length, 1);
    const mouseRecord = JSON.parse(
      await readFile(join(out, mouseFiles[0]!), 'utf8'),
    );
    assert.equal(mouseRecord.strokes[0].pointerType, 'mouse');
    assert.deepEqual(errors, []);
    await page.screenshot({ path: join(out, `pad-${width}.png`) });
    assert.deepEqual(
      await page.evaluate(() => ({
        local: Object.keys(localStorage),
        session: Object.keys(sessionStorage),
      })),
      { local: [], session: [] },
    );
    results.push({
      width,
      deviceScaleFactor: 2,
      file: id,
      mouseFile: mouseFiles[0],
      touch: true,
      mouse: true,
      resize: true,
      requests: 2,
    });
    await context.close();
  }
  await saveJson(join(out, 'results.json'), {
    browser: browser.version(),
    results,
  });
  console.log(
    JSON.stringify({ out, browser: browser.version(), results }, null, 2),
  );
} finally {
  await browser.close();
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}
