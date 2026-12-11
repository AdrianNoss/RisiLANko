// Rendert banner.html nach docs/banner.jpg (2560 x 800).
const path = require('path');
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 1280, height: 400 }, deviceScaleFactor: 2 });
  await page.goto('file://' + path.join(__dirname, 'banner.html'));
  await page.waitForLoadState('networkidle');
  await page.locator('#banner').screenshot({ path: path.join(__dirname, '..', '..', 'docs', 'banner.jpg'), type: 'jpeg', quality: 90 });
  await b.close();
})();
