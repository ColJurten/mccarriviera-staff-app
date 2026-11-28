/* global document */
/* Runs in Chromium after print media, fonts and images have settled. */
(() => {
  for (const original of document.querySelectorAll(
    '.pb-inspection, .pb-prior_damage',
  )) {
    const source = original.closest('.page');
    const units = [];
    for (const child of [...original.children]) {
      if (child.matches('.strip')) {
        const figures = [...child.querySelectorAll('figure')];
        for (let i = 0; i < figures.length; i += 6) {
          const panel = child.cloneNode(true);
          panel
            .querySelector('.thumbs')
            .replaceChildren(...figures.slice(i, i + 6));
          units.push(panel);
        }
      } else if (child.matches('.new') && child.querySelector('.dmg-list')) {
        const damage = [...child.querySelectorAll('.dmg')];
        for (let i = 0; i < damage.length; i += 4) {
          const panel = child.cloneNode(true);
          panel
            .querySelector('.dmg-list')
            .replaceChildren(...damage.slice(i, i + 4));
          units.push(panel);
        }
      } else if (child.matches('.prior')) {
        units.push(...child.children);
      } else units.push(child);
    }
    original.replaceChildren();
    let current = original;
    let last = source;
    for (const unit of units) {
      current.append(unit);
      if (
        current.scrollHeight > current.clientHeight + 1 &&
        current.children.length > 1
      ) {
        const next = source.cloneNode(true);
        next.querySelector('.pb').replaceChildren(unit);
        last.after(next);
        current = next.querySelector('.pb');
        last = next;
      }
    }
  }
  const pages = [...document.querySelectorAll('.page')];
  for (const [i, pg] of pages.entries()) {
    pg.querySelector('.pf .pg b').textContent =
      document.documentElement.lang === 'fr'
        ? `Page ${i + 1} / ${pages.length}`
        : `Page ${i + 1} of ${pages.length}`;
  }
})();
