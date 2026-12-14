// Rendert banner.html nach docs/banner.jpg (Deutsch) und docs/banner-en.jpg (Englisch), je 2560 x 800.
// Englisch: Texte aus den data-en-Attributen, Gebietsnamen der Karte aus maps/erde/map.json ("names.en").
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..', '..');

function englishMap() {
  const map = JSON.parse(fs.readFileSync(path.join(root, 'maps', 'erde', 'map.json'), 'utf8'));
  let svg = fs.readFileSync(path.join(root, 'maps', 'erde', 'map.svg'), 'utf8');
  for (const item of [...map.territories, ...map.continents]) {
    const en = item.names?.en;
    if (!en) continue;
    const esc = (s) => s.replace(/&/g, '&amp;');
    svg = svg.split(`>${esc(item.name)}</text>`).join(`>${esc(en)}</text>`);
  }
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
}

(async () => {
  const b = await chromium.launch();
  for (const lang of ['de', 'en']) {
    const page = await b.newPage({ viewport: { width: 1280, height: 400 }, deviceScaleFactor: 2 });
    await page.goto('file://' + path.join(__dirname, 'banner.html'));
    if (lang === 'en') {
      await page.evaluate((src) => {
        document.documentElement.lang = 'en';
        for (const el of document.querySelectorAll('[data-en]')) el.textContent = el.dataset.en;
        document.getElementById('map').src = src;
      }, englishMap());
    }
    await page.waitForLoadState('networkidle');
    await page.waitForFunction(() => document.getElementById('map').complete);
    const name = lang === 'en' ? 'banner-en.jpg' : 'banner.jpg';
    await page.locator('#banner').screenshot({ path: path.join(root, 'docs', name), type: 'jpeg', quality: 90 });
    await page.close();
  }
  await b.close();
})();
