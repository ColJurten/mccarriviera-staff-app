#!/usr/bin/env python3
"""Render template v2 once; reject unsafe geometry before making it stampable."""
import argparse
import hashlib
import json
import platform
import threading
import time
from pathlib import Path

import jinja2
import psutil
from playwright.sync_api import sync_playwright
from pypdf import PdfReader
from fixtures import HERE, TEMPLATE, FONT_DIR, fixture, prototype

# These rules prevent flex children hiding overflow,
# give variable sections continuation pages, and reserve a constant footer height.
CSS = '''
.pb > *, .panel, .section { flex-shrink: 0; }
.pb-inspection .panels { flex: none; min-height: auto; }
.pb-inspection .panel { min-height: auto; overflow: visible; }
.thumbs.nine { grid-template-columns: repeat(6, 1fr); }
.pf { height: 14mm; }
'''
INSPECT = r'''() => {
  const errors = [];
  const pages = [...document.querySelectorAll('.page')];
  const boxes = pages.map((pg, i) => {
    const pr = pg.getBoundingClientRect();
    const body = pg.querySelector('.pb').getBoundingClientRect();
    const sig = pg.querySelector('.sigrow').getBoundingClientRect();
    for (const el of pg.querySelectorAll('main, main *, .sigrow, .sigrow *, footer, footer *')) {
      if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) {
        // Inline boxes have no client dimensions; Range checks below cover their text.
        if (getComputedStyle(el).display !== 'inline') errors.push({page: i+1, what: el.className || el.tagName, type:'overflow'});
      }
      if (el.closest('main') && !el.matches('main')) {
        const r = el.getBoundingClientRect();
        if (r.bottom > body.bottom + 1 || r.right > body.right + 1 || r.left < body.left - 1)
          errors.push({page: i+1, what: el.className || el.tagName, type:'bounds'});
      }
      for (const node of el.childNodes) if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) {
        const range = document.createRange(); range.selectNodeContents(node);
        const container = el.closest('td, th, figcaption, .acc, .when, .lbl') || el;
        const r = container.getBoundingClientRect();
        for (const t of range.getClientRects()) if (t.right > r.right + 1 || t.left < r.left - 1 || t.bottom > r.bottom + 1)
          errors.push({page: i+1, what: container.className || container.tagName, type:'text'});
      }
    }
    if (body.bottom > sig.top + 1) errors.push({page:i+1,what:'body/signature',type:'overlap'});
    const rect = el => {
      const r = el.getBoundingClientRect();
      const sx = (210 * 72 / 25.4) / pr.width, sy = (297 * 72 / 25.4) / pr.height;
      return {x:(r.left-pr.left)*sx, y:(pr.bottom-r.bottom)*sy, width:r.width*sx, height:r.height*sy};
    };
    const drawing = [...pg.querySelectorAll('.sigblock .sigbox .img')].map(rect);
    return {page:i+1, width:210*72/25.4, height:297*72/25.4, departure:drawing[0], return:drawing[1]};
  });
  const contract = document.querySelector('.pb-contract');
  const frame = contract.getBoundingClientRect();
  const contentBottom = Math.max(frame.top,
    ...[...contract.children].map(child => child.getBoundingClientRect().bottom));
  const remainingHeight = frame.bottom - contentBottom;
  if (remainingHeight < 0) errors.push({page:1,what:'contract headroom',type:'bounds'});
  return {errors, boxes, contractPages:document.querySelectorAll('.pb-contract').length,
    page1:{availableHeight:frame.height, contentHeight:contentBottom-frame.top,
      remainingHeight, remainingMm:remainingHeight*25.4/96,
      valueFontPt:parseFloat(getComputedStyle(contract.querySelector('td')).fontSize)*.75},
    thumbnails:document.querySelectorAll('.pb-inspection img, .pb-prior_damage img').length,
    fullPhotos:document.querySelectorAll('.annex figure').length,
    damage:document.querySelectorAll('.new .dmg').length};
}'''


def render(photos, maximum, lang, out):
    started = time.perf_counter()
    out.mkdir(parents=True, exist_ok=True)
    for name in ('geometry.json','preview.pdf','rejected.pdf'):
        (out / name).unlink(missing_ok=True)
    data = fixture(photos, maximum)
    snapshot = json.dumps(data, ensure_ascii=False, sort_keys=True).encode()
    (out / 'snapshot.json').write_bytes(snapshot)
    pics = prototype.make_pictures(data, out)
    t = json.loads((TEMPLATE / 'i18n' / f'{lang}.json').read_text())
    pages, view = prototype.build_pages(data, 'final', t, prototype.Fmt(t), pics)
    for p in pages:
        for name in ('sig_left', 'sig_right'):
            p[name] = {'label': p[name]['label'], 'image': None, 'text': '', 'when': ''}
    doc = {'number': data['contract']['number'], 'stage_label': t['meta']['stage_final'],
           'specimen': True, 'generated': prototype.fill(t['footer']['generated'],
               date=prototype.Fmt(t).datetime(data['generated_at']), tpl=data['template_version'],
               terms=data['terms_versions'].get(lang) or t['footer']['terms_none'])}
    fonts = ''.join(f'@font-face {{font-family:{family};font-weight:{weight};src:url("{(FONT_DIR / file).as_uri()}");}}'
                    for family, weight, file in [('Inter',400,'Inter-Regular.otf'), ('Inter',600,'Inter-SemiBold.otf'), ('Lora','400 700','Lora.ttf')])
    env = jinja2.Environment(loader=jinja2.FileSystemLoader(TEMPLATE / 'template'), autoescape=True)
    html = env.get_template('contract.html.j2').render(t=t,co=data['_company'],doc=doc,pages=pages,v=view,
        css=(TEMPLATE / 'template/contract.css').read_text()+fonts+CSS+(HERE / 'contract.css').read_text())
    path = out / 'preview.html'
    path.write_text(html)
    stop = threading.Event()
    memory = {'peakChromiumRssBytes':0, 'peakChromiumProcesses':0, 'samples':0}
    def sample():
        while not stop.is_set():
            rss, count = 0, 0
            for p in psutil.Process().children(recursive=True):
                try:
                    # Sum renderer, utility, GPU and browser processes (not Playwright's Node driver).
                    if any(s in p.name().lower() for s in ('chrome', 'chromium', 'headless_shell')):
                        rss += p.memory_info().rss
                        count += 1
                except psutil.Error:
                    pass
            memory['samples'] += 1
            if rss > memory['peakChromiumRssBytes']:
                memory.update(peakChromiumRssBytes=rss, peakChromiumProcesses=count)
            stop.wait(.05)
    sampler = threading.Thread(target=sample, daemon=True)
    sampler.start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            version = browser.version
            pg = browser.new_page()
            pg.emulate_media(media='print')
            pg.goto(path.as_uri())
            pg.evaluate('document.fonts.ready')
            pg.evaluate('Promise.all([...document.images].map(i => i.decode()))')
            pg.evaluate((HERE / 'contract-layout.js').read_text())
            pg.evaluate((HERE / 'paginate.js').read_text())
            inspected = pg.evaluate(INSPECT)
            pg.screenshot(path=str(out / 'page-1.png'), full_page=False)
            # The diagnostic PDF is never a stampable preview when validation fails.
            target = out / ('rejected.pdf' if inspected['errors'] else 'preview.pdf')
            pg.pdf(path=str(target), prefer_css_page_size=True, print_background=True)
            path.write_text(pg.content())  # Review HTML reflects measured layout and continuations.
            pg.close()
            browser.close()
    finally:
        stop.set()
        sampler.join(2)
    boxes = inspected['boxes']
    reader = PdfReader(target)
    assert len(reader.pages) == len(boxes), 'DOM/PDF page-count mismatch'
    for page, box in zip(reader.pages, boxes):
        assert abs(float(page.mediabox.width)-box['width']) < 1
        assert abs(float(page.mediabox.height)-box['height']) < 1
        sx, sy = float(page.mediabox.width)/box['width'], float(page.mediabox.height)/box['height']
        box['width'], box['height'] = float(page.mediabox.width), float(page.mediabox.height)
        for name in ('departure', 'return'):
            r = box[name]
            for k in ('x','width'): r[k] *= sx
            for k in ('y','height'): r[k] *= sy

            assert r['x'] >= 0 and r['y'] >= 0 and r['x']+r['width'] < box['width'] and r['y']+r['height'] < box['height']
    for box in boxes:
        for name in ('departure','return'):
            assert all(abs(box[name][k]-boxes[0][name][k]) < .05 for k in box[name]), 'Inconsistent box positions'
    assert inspected['contractPages'] == 1, 'Contract sections must stay on page 1'
    assert inspected['fullPhotos'] == photos, inspected
    assert inspected['thumbnails'] == photos, inspected
    assert memory['peakChromiumRssBytes'] > 0, 'Chromium memory sampler missed process tree'
    expected_damage = 10 if photos == 30 else 4
    assert inspected['damage'] == expected_damage, inspected
    metrics = {'photos':photos, 'maximumFields':maximum, 'language':lang, 'pages':len(boxes),
        'renderSeconds':time.perf_counter()-started,'bytes':target.stat().st_size,
        'chromium':version, 'python':platform.python_version(), 'host':platform.platform(),
        'photoDimensions':[1600,1200], 'thumbnailDimensions':[480,360],
        'memory':{**memory,'method':'sum RSS of all Chromium descendant processes every 50 ms; shared pages counted per process'},
        'validation':inspected}
    (out / 'render.json').write_text(json.dumps(metrics, indent=2))
    if inspected['errors']:
        # Do not leave a previously accepted manifest beside newly rejected output.
        (out / 'geometry.json').unlink(missing_ok=True)
        (out / 'preview.pdf').unlink(missing_ok=True)
        raise ValueError(f"Layout rejected: {len(inspected['errors'])} overflows/bounds violations; see {out / 'render.json'}")
    manifest = {'schemaVersion':1,'origin':'bottom-left','unit':'pt',
        'previewSha256':hashlib.sha256(target.read_bytes()).hexdigest(),
        'snapshotSha256':hashlib.sha256(snapshot).hexdigest(),
        'template':'v2-spike-layout-2','fixture':f'synthetic-{photos}-{"maximum" if maximum else "normal"}-{lang}', 'pages':boxes}
    (out / 'geometry.json').write_text(json.dumps(manifest, indent=2))
    return metrics


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--photos', type=int, choices=[10,30], default=30)
    p.add_argument('--max-fields', action='store_true')
    p.add_argument('--lang', choices=['fr','en'], default='fr')
    p.add_argument('--out', type=Path, default=HERE / 'output/30-fr')
    a = p.parse_args([arg for arg in __import__('sys').argv[1:] if arg != '--'])
    result = render(a.photos, a.max_fields, a.lang, a.out.resolve())
    print(json.dumps({k:v for k,v in result.items() if k != 'validation'}, indent=2))
