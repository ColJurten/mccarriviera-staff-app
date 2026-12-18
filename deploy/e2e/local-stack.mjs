// Disposable acceptance stack. No developer env file is sourced or overwritten.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import https from 'node:https';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { repeatEach } from './playwright-args.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const browserArgs = process.argv.slice(2);
const repeats = repeatEach(browserArgs);
const directory = await mkdtemp(path.join(tmpdir(), 'mcr-stack-'));
const project = `mcr-stack-${randomBytes(4).toString('hex')}`;
const envFile = path.join(directory, 'local.env');
let env = { ...process.env, LOCAL_SECRETS_DIR: directory };
const composeArgs = [
  'compose',
  '-p',
  project,
  '--env-file',
  envFile,
  '-f',
  'deploy/compose.local.yml',
];
const run = (binary, args, options = {}, seconds = 300) =>
  new Promise((resolve, reject) => {
    const child = spawn(
      'timeout',
      ['--signal=TERM', String(seconds), binary, ...args],
      {
        cwd: root,
        env,
        stdio: options.input ? ['pipe', 'inherit', 'inherit'] : 'inherit',
        ...options,
      },
    );
    if (options.input) child.stdin.end(options.input);
    child.once('error', reject);
    child.once('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`${binary} failed (${code})`)),
    );
  });
const compose = (...args) => run('docker', [...composeArgs, ...args]);
// Test-only override permits coexistence with another checkout's stopped network.
const networkPrefix = process.env.STACK_TEST_NETWORK_PREFIX ?? '172.30.40';
if (!/^172\.30\.(?:[1-9]\d?|1\d\d|2[0-4]\d|25[0-4])$/.test(networkPrefix))
  throw new Error('Invalid test network prefix');
if (networkPrefix !== '172.30.40') {
  const overrideFile = path.join(directory, 'network.yml');
  await writeFile(
    overrideFile,
    `services:
  caddy:
    networks:
      default:
        ipv4_address: ${networkPrefix}.10
  api:
    environment:
      TRUSTED_PROXY_IP: ${networkPrefix}.10
networks:
  default:
    ipam:
      config: !override
        - subnet: ${networkPrefix}.0/24
`,
  );
  composeArgs.push('-f', overrideFile);
}
const probes = new Set();
let cleaning;
const cleanup = () =>
  (cleaning ??= (async () => {
    try {
      for (const name of probes) {
        await run('docker', ['rm', '--force', name], { stdio: 'ignore' }).catch(
          () => {},
        );
      }
      if (!existsSync(envFile)) return;
      await compose(
        'down',
        '-v',
        '--rmi',
        'local',
        '--remove-orphans',
        '--timeout',
        '10',
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  })());
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    void cleanup().finally(() => process.exit(1));
  });
try {
  // Keep the throwing route out of ordinary production exports. Only Caddy's
  // disposable browser image sees this temporary, isolated copy of the app.
  const browserContext = path.join(directory, 'browser-context');
  await mkdir(browserContext);
  for (const source of [
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    'tsconfig.base.json',
    '.dockerignore',
    'app',
    'packages/shared',
    'deploy/caddy',
  ]) {
    await cp(path.join(root, source), path.join(browserContext, source), {
      recursive: true,
      filter: (file) =>
        ![
          'node_modules',
          'dist',
          'dist-ios',
          '.expo',
          'test-results',
          'playwright-report',
        ].includes(path.basename(file)),
    });
  }
  await writeFile(
    path.join(browserContext, 'app/src/app/(shell)/route-error.tsx'),
    "export { default, ErrorBoundary } from '../../../e2e/fixtures/route-error';\n",
  );
  const browserOverride = path.join(directory, 'browser.yml');
  await writeFile(
    browserOverride,
    `services:\n  caddy:\n    build:\n      context: ${JSON.stringify(browserContext)}\n`,
  );
  composeArgs.push('-f', browserOverride);
  await run('bash', ['scripts/local-secrets.sh']);
  const entries = (await readFile(envFile, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => {
      const equal = line.indexOf('=');
      return [line.slice(0, equal), line.slice(equal + 1)];
    });
  env = { ...env, ...Object.fromEntries(entries), DB_DISPOSABLE: '1' };
  await compose('up', '-d', '--build', '--wait', 'postgres', 'garage');
  await compose('run', '--build', '--rm', '--no-deps', 'garage-init');
  await run('pnpm', ['db:migrate']);
  await run('pnpm', ['db:seed']);
  await run(
    'docker',
    [
      ...composeArgs,
      'exec',
      '-T',
      'postgres',
      'psql',
      '-U',
      'postgres',
      '-d',
      'mcr',
      '-v',
      'ON_ERROR_STOP=1',
      '-q',
    ],
    {
      input: (
        await Promise.all(
          ['vehicle', 'client'].map((kind) =>
            readFile(
              path.join(root, 'deploy/e2e/' + kind + '-fixtures.sql'),
              'utf8',
            ),
          ),
        )
      ).join('\n'),
    },
  );
  const password = randomBytes(24).toString('hex');
  const passwordFile = path.join(directory, 'password');
  await writeFile(passwordFile, password, { mode: 0o600 });
  await run('pnpm', [
    '--filter',
    '@mccarriviera/api',
    'staff',
    'create',
    '--bootstrap',
    '--email',
    'stack-agent@example.invalid',
    '--name',
    'Agent fictif',
    '--password-file',
    passwordFile,
  ]);
  // Every client repeat performs first-time enrollment on its own disposable account.
  const clientLayouts = Array.from({ length: repeats }, (_, index) =>
    ['phone', 'laptop'].map(
      (layout) => `clients-${layout}${index ? '-r' + index : ''}`,
    ),
  ).flat();
  for (const layout of [
    'phone',
    'laptop',
    'expiry-phone',
    'expiry-laptop',
    'fleet-phone',
    'fleet-laptop',
    ...clientLayouts,
  ]) {
    await run('pnpm', [
      '--filter',
      '@mccarriviera/api',
      'staff',
      'create',
      '--actor',
      '00000000-0000-4000-8000-000000000001',
      '--email',
      `stack-${layout}@example.invalid`,
      '--name',
      'Agent navigateur fictif',
      '--password-file',
      passwordFile,
    ]);
  }
  await compose('up', '-d', '--build', '--wait');
  const caFile = path.join(directory, 'root.crt');
  await compose(
    'cp',
    'caddy:/data/caddy/pki/authorities/local/root.crt',
    caFile,
  );
  const ca = await readFile(caFile);
  const get = (url) =>
    new Promise((resolve, reject) => {
      https
        .get(`https://localhost${url}`, { ca, timeout: 10000 }, (response) => {
          const chunks = [];
          response.on('data', (chunk) => chunks.push(chunk));
          response.on('end', () =>
            resolve({
              status: response.statusCode,
              headers: response.headers,
              body: Buffer.concat(chunks).toString(),
            }),
          );
        })
        .on('error', reject)
        .on('timeout', function () {
          this.destroy(new Error('HTTPS probe timeout'));
        });
    });
  for (const url of [
    '/',
    '/vehicles/demo',
    '/api/health',
    '/api/health?unexpected=1',
    '/api',
    '/api/missing',
  ]) {
    const response = await get(url);
    const csp = response.headers['content-security-policy'];
    assert.ok(csp?.includes("script-src 'self';"));
    assert.ok(!/unsafe-eval|unsafe-inline/.test(csp));
    assert.equal(
      response.headers['strict-transport-security'],
      'max-age=31536000',
    );
    assert.equal(response.headers['x-content-type-options'], 'nosniff');
    assert.equal(response.headers['referrer-policy'], 'no-referrer');
    assert.equal(response.headers['x-frame-options'], 'DENY');
    if (url.startsWith('/api'))
      assert.equal(response.headers['cache-control'], 'no-store');
    if (url === '/api') assert.equal(response.status, 404);
    else if (url === '/api/missing') assert.equal(response.status, 401);
    else if (url.includes('?')) assert.equal(response.status, 400);
    else assert.equal(response.status, 200);
    if (url === '/api/health')
      assert.deepEqual(JSON.parse(response.body), {
        database: 'ok',
        storage: 'ok',
      });
    if (!url.startsWith('/api'))
      assert.match(response.body, /<div id="root"><\/div>/);
  }
  process.stdout.write(
    'CA-verified HTTPS, deep links, API refusal and strict headers passed.\n',
  );

  // Two real network clients, each forging a different earlier-hop chain.
  // The fourth request from one peer must exhaust its own budget; the other
  // peer must still get an ordinary credential refusal. Never log response bodies.
  for (const [ip, expected] of [
    [`${networkPrefix}.20`, [401, 401, 401, 429]],
    [`${networkPrefix}.21`, [401]],
  ]) {
    const name = `${project}-probe-${ip.split('.').at(-1)}`;
    probes.add(name);
    const input = `import assert from 'node:assert/strict';
      import https from 'node:https';
      for (const [i, status] of ${JSON.stringify(expected)}.entries()) {
        const actual = await new Promise((resolve, reject) => {
          const r = https.request({ hostname: 'caddy', servername: 'localhost', path: '/api/auth/native/sign-in', timeout: 10000,
          method: 'POST', headers: { 'Content-Type': 'application/json',
          'Host': 'localhost', 'X-Forwarded-For': '198.51.100.' + (i + 1) + ', 203.0.113.1',
          'Forwarded': 'for=198.51.100.' + (i + 1) }
          }, response => { response.resume(); response.on('end', () => resolve(response.statusCode)); });
          r.on('error', reject);
          r.on('timeout', () => r.destroy(new Error('Probe timeout')));
          r.end(JSON.stringify({email: 'unknown-' + i + '@example.invalid', password: 'synthetic-invalid-password'}));
        });
        assert.equal(actual, status);
      }`;
    // Resolve localhost to Caddy while retaining the certificate's hostname.
    await run(
      'docker',
      [
        'run',
        '--rm',
        '--name',
        name,
        '-i',
        '--network',
        `${project}_default`,
        '--ip',
        ip,
        '--add-host',
        `caddy:${networkPrefix}.10`,
        '-v',
        `${caFile}:/tmp/root.crt:ro`,
        '-e',
        'NODE_EXTRA_CA_CERTS=/tmp/root.crt',
        'node:22.21.1-bookworm-slim',
        'node',
        '--input-type=module',
      ],
      { input },
    );
    probes.delete(name);
  }
  process.stdout.write(
    'Independent client IP budgets and forged forwarding checks passed.\n',
  );

  // Chromium uses a private NSS database; never alter the developer's CA store.
  const browserHome = path.join(directory, 'browser-home');
  const nss = path.join(browserHome, '.pki', 'nssdb');
  await mkdir(nss, { recursive: true });
  await run('certutil', ['-N', '-d', `sql:${nss}`, '--empty-password']);
  await run('certutil', [
    '-A',
    '-d',
    `sql:${nss}`,
    '-n',
    'mcr-stack-test',
    '-t',
    'C,,',
    '-i',
    caFile,
  ]);
  env = {
    ...env,
    HOME: browserHome,
    PLAYWRIGHT_BROWSERS_PATH:
      process.env.PLAYWRIGHT_BROWSERS_PATH ??
      path.join(homedir(), '.cache', 'ms-playwright'),
    NODE_EXTRA_CA_CERTS: caFile,
    STACK_BASE_URL: 'https://localhost',
    STACK_PASSWORD_FILE: passwordFile,
    STACK_POSTGRES_CONTAINER: `${project}-postgres-1`,
    DB_DISPOSABLE: '1',
  };
  // Serial real-auth journeys include deliberate pacing against the IP limiter.
  // Optional Playwright arguments support focused local verification; CI runs every spec.
  await run(
    'pnpm',
    ['--filter', '@mccarriviera/app', 'test:browser', ...browserArgs],
    {},
    600,
  );
  await compose('stop', 'api');
  const unavailable = await get('/api/health');
  assert.equal(unavailable.status, 502);
  assert.equal(unavailable.headers['cache-control'], 'no-store');
  assert.ok(
    unavailable.headers['content-security-policy'].includes(
      "script-src 'self';",
    ),
  );
  assert.equal(unavailable.headers['x-frame-options'], 'DENY');
  process.stdout.write(
    'Proxy-generated API errors retain no-store and security headers.\n',
  );
} finally {
  await cleanup();
}
