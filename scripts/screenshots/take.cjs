// Erzeugt die README-Screenshots in docs/screenshots/ neu.
//
// Vorher einen frischen Server starten (ohne Sessions), etwa:
//   cd client && npm run build && cd ..
//   cd server && go build -o /tmp/risilanko ./cmd/risilanko && cd ..
//   DATA=$(mktemp -d) && cp scripts/screenshots/rangliste-demo.json $DATA/rangliste.json
//   cp scripts/screenshots/bestenliste-demo.json $DATA/bestenliste.json
//   RISILANKO_MAPS_DIR=maps RISILANKO_CLIENT_DIR=client/dist RISILANKO_ADMIN_PASSWORD=test \
//     RISILANKO_DICE_SECONDS=4 RISILANKO_MUSIC_DIR=$(mktemp -d) RISILANKO_DATA_DIR=$DATA /tmp/risilanko &
//
// rangliste-demo.json ist ein ausgedachter Abend mit vier Partien, damit die
// Rangliste auf Startseite und im Dialog nicht leer ist; bestenliste-demo.json
// sind sechs ausgedachte Abende für die ewige Bestenliste.
//   node scripts/screenshots/take.cjs
//
// Braucht Playwright mit Chromium. Die Bilder erneuert der Workflow screenshots.yml nach jedem Release;
// vorhandene Bilder nicht in Pull Requests committen, das führt zu Merge-Konflikten.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BASE = process.env.RISILANKO_URL || 'http://localhost:8080';
const ADMIN = process.env.RISILANKO_ADMIN_PASSWORD || 'test';
// SHOT_LANG=en erzeugt dieselben Bilder mit englischer Oberfläche in docs/screenshots/en/
// (für README.md und die Projektseite); ohne Angabe Deutsch in docs/screenshots/.
const LANG = process.env.SHOT_LANG === 'en' ? 'en' : 'de';
const OUT = path.join(__dirname, '..', '..', 'docs', 'screenshots', ...(LANG === 'en' ? ['en'] : []));

// Texte der Oberfläche für Selektoren: deutscher Schlüssel, englisch über client/src/i18n-en.ts.
const EN = (() => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'src', 'i18n-en.ts'), 'utf8');
  // Objektliteral mit Kommentaren: als JavaScript auswerten (eigene Datei aus dem Repo).
  return new Function(`return ${src.slice(src.indexOf('= {') + 2, src.lastIndexOf('}') + 1)}`)();
})();
const L = (de, vars = {}) => {
  let s = LANG === 'en' ? (EN[de] ?? de) : de;
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  return s;
};
// Inhalte, die Spieler eintippen (Session-Namen, Feldpost), passend zur Sprache.
const X = (de, en) => (LANG === 'en' ? en : de);
const VIEW = { width: 1600, height: 950 };

const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.jpg`), type: 'jpeg', quality: 82 });

// Kurzer Sinuston als WAV, Platzhalter für hochgeladene Musik.
function sineWav(freq, seconds, rate = 8000) {
  const n = seconds * rate;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 8000), 44 + i * 2);
  return buf;
}

async function api(p, body) {
  const res = await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return res.json();
}

// Klickt die Armee-Marke des ersten passenden Gebiets, das kein Fenster verdeckt.
async function clickTerritory(page, selector, shift = false) {
  // Nachschub-Übersicht zu Rundenbeginn wegklicken, sie liegt über der Karte.
  if (await page.locator('#g-supply:not([hidden])').count()) await page.click('#g-supply .supply-ok');
  const ids = await page.locator(selector).evaluateAll((els) => els.map((e) => e.getAttribute('data-territory')));
  for (const id of ids) {
    const box = await page.locator(`circle[data-token="${id}"]`).boundingBox();
    if (!box) continue;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const free = await page.evaluate(([px, py]) => !!document.elementFromPoint(px, py)?.closest('#g-map'), [x, y]);
    if (!free) continue;
    if (shift) await page.keyboard.down('Shift');
    await page.mouse.click(x, y);
    if (shift) await page.keyboard.up('Shift');
    await page.waitForTimeout(150);
    return true;
  }
  return false;
}

// Wählt ein eigenes Gebiet als Ausgangspunkt, von dem aus es Ziele gibt.
async function pickSource(page, targets = '.map-territory.target') {
  const ids = await page.locator('.map-territory.mine').evaluateAll((els) => els.map((e) => e.getAttribute('data-territory')));
  for (const id of ids) {
    if (!(await clickTerritory(page, `.map-territory[data-territory="${id}"]`))) continue;
    if (await page.locator(targets).count()) return id;
  }
  return null;
}

// Plant einen Angriff per Klickfolge: Ausgangsgebiet, Ziel, Armeen bestätigen.
// Ohne Angabe greift niemand einen Paktpartner an.
async function planAttack(page, targets = '.map-territory.target:not(.pact-target)') {
  if (!(await pickSource(page, targets))) return null;
  const target = await page.locator(targets).first().getAttribute('data-territory');
  if (!(await clickTerritory(page, targets))) return null;
  await page.click('.amount-dialog button[type=submit]');
  return target;
}

// Alle bestätigen das offene Tor (Weiter, Zum Kampf, OK), wo sie gefragt sind.
async function confirmAll(pages) {
  for (const p of pages) {
    const b = p.locator('.confirm-button');
    if (await b.count()) await b.first().click().catch(() => {});
  }
}

// Bestätigt und würfelt künftig von selbst, damit lange Partien durchlaufen.
async function autopilot(page) {
  await page.evaluate(() => setInterval(() => document.querySelector('.confirm-button')?.click(), 400));
}

(async () => {
  const browser = await chromium.launch();
  const newPage = async () => {
    const p = await (await browser.newContext({ viewport: VIEW, locale: LANG === 'en' ? 'en-US' : 'de-DE' })).newPage();
    p.on('pageerror', (e) => console.log('Seitenfehler:', e.message));
    return p;
  };

  // Startseite mit zwei Sessions
  const freitag = await api('/api/sessions', { name: X('Freitagsrunde', 'Friday night'), password: 'pferd' });
  const turnier = await api('/api/sessions', { name: X('Turnier Tisch 2', 'Tournament table 2') });

  // Drei Spieler in der Freitagsrunde
  const names = ['Anna', 'Ben', 'Clara'];
  const pages = [];
  for (const name of names) {
    const p = await newPage();
    await p.goto(BASE);
    await p.evaluate(([id, access]) => localStorage.setItem(`risilanko.access.${id}`, access), [freitag.id, freitag.access]);
    await p.goto(`${BASE}/s/${freitag.id}`);
    await p.waitForSelector(`text=${L('Dem Feldherrentisch beitreten')}`);
    await p.fill('input', name);
    await p.click('button[type=submit]');
    await p.waitForSelector('#seats');
    pages.push(p);
  }
  const [anna, ben, clara] = pages;
  // Beamer: zeigt die Partie für alle im Raum, schaut nur zu.
  const beamer = await newPage();
  await beamer.goto(BASE);
  await beamer.evaluate(([id, access]) => localStorage.setItem(`risilanko.access.${id}`, access), [freitag.id, freitag.access]);
  await beamer.goto(`${BASE}/s/${freitag.id}?beamer`);
  await beamer.click('.beamer-window');
  const visitor = await newPage();
  await visitor.goto(BASE);
  await visitor.waitForSelector('.session-item');
  await visitor.waitForTimeout(3200);
  await shot(visitor, 'startseite');

  for (let i = 0; i < 3; i++) {
    await pages[i].click(`#seats li:nth-child(${i + 1}) button`);
    await pages[i].waitForTimeout(200);
  }
  for (const p of [ben, clara]) {
    await p.click(`button:has-text("${L('Bereit')}")`);
    await p.waitForTimeout(200);
  }
  await anna.waitForTimeout(400);
  await shot(anna, 'lobby');
  await beamer.waitForSelector('.beamer-seats li:nth-child(3)');
  await beamer.waitForTimeout(300);
  await shot(beamer, 'beamer-lobby');
  await anna.click(`button:has-text("${L('Bereit')}")`);
  await anna.waitForTimeout(200);
  await anna.click(`button:has-text("${L('Partie starten')}")`);
  for (const p of pages) await p.waitForSelector('.game .army-count');

  // Aufstellung überspringen: danach blinken die gesetzten Armeen, alle bestätigen.
  for (const p of pages) await p.click(`button:has-text("${L('Befehle abgeben')}")`);
  for (const p of pages) await p.waitForSelector('.gate-card:not([hidden]) .confirm-button');
  await confirmAll([ben, clara]);
  await anna.waitForSelector('.gate-players .ready-chip.yes');
  await anna.waitForTimeout(500);
  await shot(anna, 'bestaetigen');
  await confirmAll([anna]);

  // Verstärkungsphase: Anna setzt ihren Nachschub, alle geben ab und bestätigen.
  await anna.waitForSelector(`#g-phase:has-text("${L('Verstärken')}")`);
  await anna.waitForSelector(`button:has-text("${L('Befehle abgeben')}")`);
  // Zu Rundenbeginn: Übersicht über Gebiete und Nachschub aller Feldherren.
  await anna.waitForSelector('#g-supply:not([hidden])');
  await anna.waitForTimeout(300);
  await shot(anna, 'nachschub');
  await clickTerritory(anna, '.map-territory.mine', true);
  await anna.waitForTimeout(300);
  await shot(anna, 'verstaerkung');

  // Bündnisse: Anna bietet Ben einen Waffenstillstand an, Ben nimmt an und möchte
  // ihn gleich wieder beenden. Clara bietet Anna ebenfalls einen an; Anna sieht
  // beides im Fenster (Taste B) und lehnt Bens Vorschlag ab, der Pakt bleibt.
  const offerPact = async (p, to, rounds) => {
    await p.keyboard.press('b');
    await p.selectOption('.pact-form select >> nth=0', { label: to });
    await p.selectOption('.pact-form select >> nth=1', String(rounds));
    await p.click(`button:has-text("${L('Pakt anbieten')}")`);
    await p.waitForTimeout(300);
    await p.keyboard.press('b');
  };
  await offerPact(anna, 'Ben', 3);
  await ben.keyboard.press('b');
  await ben.click(`.pact-offer button:has-text("${L('Annehmen')}")`);
  await ben.click(`.pact-list button:has-text("${L('Beenden')}")`);
  await ben.keyboard.press('b');
  await offerPact(clara, 'Anna', 2);
  await anna.keyboard.press('b');
  await anna.waitForSelector('.pact-offer');
  await anna.waitForTimeout(400);
  await shot(anna, 'buendnisse');
  await anna.click(`.pact-end button:has-text("${L('Ablehnen')}")`);
  await anna.keyboard.press('b');
  for (const p of pages) await p.click(`button:has-text("${L('Befehle abgeben')}")`);
  for (const p of pages) await p.waitForSelector('.gate-card:not([hidden]) .confirm-button');
  await confirmAll(pages);
  await anna.waitForSelector(`#g-phase:has-text("${L('Planung')}")`);
  await anna.waitForSelector(`button:has-text("${L('Befehle abgeben')}")`);
  await anna.waitForTimeout(600);

  // Planung: angreifen, dann per erneutem Klick aufs Ziel einen Vorstoß planen
  const attacked = await planAttack(anna);
  if (attacked && (await clickTerritory(anna, `.map-territory[data-territory="${attacked}"]`)) && (await clickTerritory(anna, '.map-territory.target'))) {
    await anna.click('.amount-dialog button[type=submit]');
  }
  // Ohne Vorstoß bleibt die Änderung des Angriffs offen: schließen, die Karte soll frei sein.
  if (await anna.locator('.amount-dialog').count()) await anna.keyboard.press('Escape');
  // Clara meldet sich bereit, damit die Feldherrenliste beide Zustände zeigt.
  await pages[2].click(`button:has-text("${L('Befehle abgeben')}")`);
  await anna.waitForSelector('.g-player .ready-chip.yes');
  await anna.waitForTimeout(300);
  await shot(anna, 'planung');
  // Der Beamer zeigt dieselbe Lage ohne Annas geplante Angriffe, dafür die Live-Rangliste.
  await beamer.waitForSelector('.beamer-rank .ready-chip.yes');
  await beamer.waitForTimeout(300);
  await shot(beamer, 'beamer');

  // Dieselbe Planung in der anderen Sprache: Ben stellt die Sprache kurz um.
  const other = LANG === 'en' ? 'de' : 'en';
  await ben.evaluate((l) => localStorage.setItem('risilanko.lang', l), other);
  await ben.reload();
  await ben.waitForSelector('.game .army-count');
  await ben.waitForSelector(`text=${other === 'en' ? EN['Befehle abgeben'] : 'Befehle abgeben'}`);
  await ben.waitForTimeout(600);
  await shot(ben, 'englisch');
  await ben.evaluate((l) => localStorage.setItem('risilanko.lang', l), LANG);
  await ben.reload();
  await ben.waitForSelector(`text=${L('Befehle abgeben')}`);

  // Feldpost
  await anna.keyboard.press('c');
  await anna.waitForTimeout(300);
  await anna.selectOption('.chat-form select', { label: L('an {name}', { name: 'Ben' }) });
  await anna.fill('.chat-form input', X('Wollen wir gemeinsam gegen Clara?', 'Shall we team up against Clara?'));
  await anna.press('.chat-form input', 'Enter');
  await anna.selectOption('.chat-form select', 'all');
  await anna.fill('.chat-form input', X('Viel Glück allen!', 'Good luck, everyone!'));
  await anna.press('.chat-form input', 'Enter');
  await ben.waitForTimeout(400);
  await ben.click('.chat-toggle');
  await ben.waitForTimeout(500);
  await shot(ben, 'feldpost');
  await ben.click('.chat-toggle');
  await anna.keyboard.press('Escape');

  // Einstellungsdialog
  await clara.click('.settings-btn');
  await clara.waitForSelector('.settings-dialog[open]');
  await clara.waitForTimeout(300);
  await shot(clara, 'einstellungen');
  await clara.click(`button:has-text("${L('Fertig')}")`);

  // Tastenkürzel: Taste ? öffnet die Einstellungen bei der Übersicht.
  await clara.keyboard.press('?');
  await clara.waitForSelector('.settings-dialog[open]');
  await clara.waitForTimeout(300);
  await shot(clara, 'tastenkuerzel');
  await clara.click(`button:has-text("${L('Fertig')}")`);

  // Info-Dialog mit Version, Autor und GitHub-Link
  await clara.click('.info-btn');
  await clara.waitForSelector('.info-dialog[open]');
  await clara.waitForTimeout(300);
  await shot(clara, 'info');
  await clara.click(`.info-dialog button:has-text("${L('Schließen')}")`);

  // Kampf: Ben greift auch an, und zwar seine Paktpartnerin Anna. Damit
  // bricht er den Pakt, und alle sehen es.
  if (!(await planAttack(ben, '.map-territory.target.pact-target'))) await planAttack(ben);
  // Clara ist schon bereit; Anna und Ben geben ab.
  for (const p of [anna, ben]) await p.click(`button:has-text("${L('Befehle abgeben')}")`);
  // Erst sehen alle die geplanten Angriffe und bestätigen.
  await clara.waitForSelector(`.gate-card:not([hidden]):has-text("${L('Die Angriffe stehen fest')}")`, { timeout: 20000 });
  await clara.waitForTimeout(1200);
  await shot(clara, 'angriffe');
  for (const p of pages) await p.waitForSelector('.gate-card:not([hidden]) .confirm-button');
  await confirmAll(pages);
  // Dann die Ansage: Gebiete blinken, beide Kontrahenten nehmen den Kampf an.
  await clara.waitForSelector('.gate-card:not([hidden]) .gate-versus', { timeout: 20000 });
  await clara.waitForTimeout(1200);
  const asked = [];
  for (const p of pages) if (await p.locator('.gate-card:not([hidden]) .confirm-button').count()) asked.push(p);
  await shot(asked[0] ?? clara, 'kampfansage');
  await confirmAll(pages);
  await clara.waitForSelector('.battle .d12:not(.spinning)', { timeout: 30000 });
  await clara.waitForTimeout(800);
  await shot(clara, 'kampf');
  await beamer.waitForSelector('.battle .d12:not(.spinning)', { timeout: 30000 });
  await shot(beamer, 'beamer-kampf');
  // Wer nicht würfelt, sieht „ROLL JETZT!“ (hier mit 4 s Auto-Würfeln schon nach 2 s).
  // Der Hinweis blinkt nur kurz vor dem Auto-Wurf; sobald er da ist, für die
  // Aufnahme festhalten.
  let nudgeShot = false;
  try {
    const nudged = await Promise.any(pages.map((p) => p.waitForSelector('#roll-now:not([hidden])', { timeout: 20000 }).then(() => p)));
    const pin = await nudged.addStyleTag({ content: '#roll-now { display: block !important; animation: none !important; }' });
    await shot(nudged, 'roll-jetzt');
    await pin.evaluate((el) => el.remove());
    nudgeShot = true;
  } catch (e) {
    console.log(e.errors?.[0]?.message ?? e.message);
  }
  if (!nudgeShot) console.log('Kein „ROLL JETZT!“ erwischt, roll-jetzt.jpg bleibt alt.');
  // Am Ende bleibt das Fenster offen, bis der Sieger OK klickt.
  for (const p of pages) await autopilot(p);

  // Bewegungsphase nach allen Kämpfen: Anna verschiebt einmal Truppen.
  await anna.waitForSelector(`#g-phase:has-text("${L('Truppen verschieben')}")`, { timeout: 180000 });
  await anna.waitForSelector(`button:has-text("${L('Befehle abgeben')}")`);
  if (await pickSource(anna)) {
    await anna.waitForTimeout(300);
    await shot(anna, 'bewegung');
    await clickTerritory(anna, '.map-territory.target');
    await anna.click('.amount-dialog button[type=submit]');
  }
  for (const p of pages) await p.click(`button:has-text("${L('Befehle abgeben')}")`);

  // Admin-Panel
  const admin = await newPage();
  await admin.goto(`${BASE}/admin`);
  await admin.fill('input', ADMIN);
  await admin.click('button[type=submit]');
  await admin.waitForSelector('.admin-sessions');
  await admin.waitForTimeout(300);
  await shot(admin, 'admin');
  const adminPage = async (id) => {
    await admin.click(`.adm-group a[href="#${id}"]`);
    await admin.waitForSelector(`[data-page="${id}"]`);
    await admin.waitForTimeout(300);
  };
  await adminPage('regeln');
  await shot(admin, 'admin-regeln');
  await adminPage('varianten');
  // Bis zu den Bündnissen scrollen
  await admin.locator('[data-path="rules.secretPacts"]').scrollIntoViewIfNeeded();
  await admin.waitForTimeout(200);
  await shot(admin, 'admin-varianten');
  await adminPage('karten');
  await admin.waitForFunction(() => [...document.querySelectorAll('.map-thumb')].every((i) => i.complete && i.naturalWidth > 0));
  await shot(admin, 'admin-karten');
  // Geänderter, noch nicht gespeicherter Wert mit Abweichung und Speichern-Leiste
  await adminPage('zeiten');
  await admin.fill('#f-planSeconds', '120');
  await admin.click('[data-path="planSeconds"] .adm-help-btn');
  await admin.waitForTimeout(300);
  await shot(admin, 'admin-zeiten');
  await admin.click('.adm-savebar .text');

  // Karteneditor mit der Erde als Vorlage, Skandinavien gewählt
  const editor = await newPage();
  await editor.goto(`${BASE}/admin/editor`);
  await editor.fill('input', ADMIN);
  await editor.click('button[type=submit]');
  await editor.waitForSelector('select');
  await editor.goto(`${BASE}/admin/editor?map=erde`);
  await editor.waitForSelector('.ed-canvas svg');
  await editor.evaluate(() => document.querySelector('#t-skandinavien path, #t-skandinavien').dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await editor.click(`button:has-text("${L('Nachbarn')}")`);
  await editor.waitForTimeout(300);
  await shot(editor, 'karteneditor');
  await editor.evaluate(() => localStorage.removeItem('risilanko.editor.draft'));
  await editor.close();

  // Admin-Panel: eigene Musik (kurze erzeugte Töne als Platzhalter)
  for (const [name, f] of [['Marsch_der_Pergamentreiter.wav', 330], ['Lagerfeuer am Rhein.wav', 262], ['Sturm_auf_die_Bastion.wav', 392]]) {
    const body = new FormData();
    body.append('file', new Blob([sineWav(f, 3)], { type: 'audio/wav' }), name);
    const res = await fetch(`${BASE}/api/admin/music`, { method: 'POST', headers: { 'X-Admin-Password': ADMIN }, body });
    if (!res.ok) console.log('Musik-Upload:', res.status, await res.text());
  }
  const music = await (await fetch(`${BASE}/api/music`)).json();
  const sturm = music.tracks.find((x) => x.title === 'Sturm auf die Bastion');
  if (sturm) await fetch(`${BASE}/api/admin/music-settings`, { method: 'POST', headers: { 'X-Admin-Password': ADMIN }, body: JSON.stringify({ victory: sturm.id }) });
  await adminPage('musik');
  await admin.waitForSelector('.music-table');
  await shot(admin, 'admin-musik');

  // Kartenreiter: Ben öffnet die Partie neu. Nur für dieses Bild bekommt seine
  // Ansicht im Browser eine volle Hand (der Server weiß davon nichts), denn in
  // den ersten Runden hat noch niemand fünf Karten.
  const benStore = await ben.evaluate(() => JSON.stringify(localStorage));
  await ben.close();

  // Wiedereinstieg ohne Token: Ein frischer Browser landet als Zuschauer und
  // bekommt den getrennten Ben zur Auswahl angeboten.
  await anna.waitForSelector('.g-player .offline');
  const stranger = await newPage();
  await stranger.goto(BASE);
  await stranger.evaluate(([id, access]) => localStorage.setItem(`risilanko.access.${id}`, access), [freitag.id, freitag.access]);
  await stranger.goto(`${BASE}/s/${freitag.id}`);
  await stranger.waitForSelector('.reclaim-btn');
  await stranger.waitForTimeout(800);
  await shot(stranger, 'wiedereinstieg');
  await stranger.close();
  const cardsPage = await newPage();
  await cardsPage.goto(BASE);
  await cardsPage.evaluate((store) => {
    for (const [k, v] of Object.entries(JSON.parse(store))) localStorage.setItem(k, v);
  }, benStore);
  await cardsPage.routeWebSocket(/\/ws/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => server.send(m));
    server.onMessage((m) => {
      const msg = JSON.parse(m);
      const view = msg.t === 'game' ? msg.view : null;
      if (view?.you && view.phase === 'reinforce') {
        const own = Object.entries(view.territories).filter(([, t]) => t.owner === view.you.playerId).map(([id]) => id);
        const foreign = Object.entries(view.territories).filter(([, t]) => t.owner !== view.you.playerId).map(([id]) => id);
        view.you.cards = [
          { id: 901, territory: own[0], symbol: 'kanone' },
          { id: 902, territory: foreign[0], symbol: 'kanone' },
          { id: 903, territory: foreign[1], symbol: 'reiter' },
          { id: 904, territory: foreign[2], symbol: 'soldat' },
          { id: 905, territory: '', symbol: 'joker' },
        ];
        const me = view.players.find((x) => x.id === view.you.playerId);
        if (me) me.cards = 5;
      }
      ws.send(JSON.stringify(msg));
    });
  });
  await cardsPage.goto(`${BASE}/s/${freitag.id}`);
  await cardsPage.waitForSelector('.game .army-count');
  await autopilot(cardsPage);
  // Eingetauscht wird in der Verstärkung zu Beginn der nächsten Runde.
  await cardsPage.waitForSelector(`#g-phase:has-text("${L('Verstärken')}")`, { timeout: 120000 });
  await cardsPage.waitForSelector(`button:has-text("${L('Befehle abgeben')}")`, { timeout: 60000 });
  if (await cardsPage.locator('#g-supply:not([hidden])').count()) await cardsPage.click('#g-supply .supply-ok');
  await cardsPage.waitForSelector('.card-joker');
  for (const sel of ['.card-kanone >> nth=0', '.card-kanone >> nth=1', '.card-joker']) await cardsPage.click(sel);
  await cardsPage.click('.card-rules summary');
  await cardsPage.waitForTimeout(400);
  await shot(cardsPage, 'karten');
  // Eingeklappter Karten-Reiter: blinkt mit ⇄, solange ein Satz eingetauscht werden kann.
  await cardsPage.keyboard.press('k');
  await cardsPage.waitForSelector('.g-cards.collapsed.trade-ready');
  const tab = await cardsPage.locator('.g-cards').boundingBox();
  await cardsPage.screenshot({
    path: path.join(OUT, 'karten-hinweis.jpg'),
    type: 'jpeg',
    quality: 82,
    animations: 'disabled',
    clip: { x: Math.max(0, tab.x - 160), y: Math.max(0, tab.y - 140), width: tab.width + 320, height: VIEW.height - Math.max(0, tab.y - 140) },
  });
  await cardsPage.keyboard.press('k');

  // Auswertung: kurze Partie mit Rundenlimit 3 am zweiten Tisch
  const players = [];
  for (const name of ['Dora', 'Emil', 'Frida']) {
    const p = await newPage();
    if (name === 'Dora') {
      // Nur für das Bild: Hat in der kurzen Partie keine Armee allein fünf
      // Gegner besiegt, bekommt Doras Ansicht einen Rambo (der Server weiß
      // davon nichts).
      await p.routeWebSocket(/\/ws/, (ws) => {
        const server = ws.connectToServer();
        ws.onMessage((m) => server.send(m));
        server.onMessage((m) => {
          const msg = JSON.parse(m);
          const view = msg.t === 'game' ? msg.view : null;
          if (view?.phase === 'finished' && !view.rambos?.length) {
            const owned = (id) => Object.entries(view.territories).find(([, t]) => t.owner === id)?.[0] ?? '';
            const [a, b] = view.players;
            view.rambos = [
              { player: a.id, territory: owned(a.id), round: 2, kills: 7, fell: true },
              { player: b.id, territory: owned(b.id), round: 3, kills: 5, fell: false },
            ];
          }
          ws.send(JSON.stringify(msg));
        });
      });
    }
    await p.goto(`${BASE}/s/${turnier.id}`);
    await p.waitForSelector(`text=${L('Dem Feldherrentisch beitreten')}`);
    await p.fill('input', name);
    await p.click('button[type=submit]');
    await p.waitForSelector('#seats');
    await p.click(`#seats li:nth-child(${players.length + 1}) button`);
    await p.waitForTimeout(200);
    players.push(p);
  }
  const [dora] = players;
  await dora.selectOption('#variant select', 'rounds');
  await dora.waitForSelector('.round-limit');
  await dora.fill('.round-limit', '3');
  await dora.press('.round-limit', 'Enter');
  await dora.locator('.round-limit').blur();
  await dora.waitForTimeout(300);
  for (const p of players) await p.click(`button:has-text("${L('Bereit')}")`);
  await dora.waitForTimeout(300);
  await dora.click(`button:has-text("${L('Partie starten')}")`);
  for (const p of players) await p.waitForSelector('.game .army-count');
  for (const p of players) await autopilot(p);
  for (const p of players) await p.click(`button:has-text("${L('Befehle abgeben')}")`);
  for (let round = 1; round <= 3; round++) {
    await dora.waitForSelector(`#g-round:has-text("${L('Runde {n}', { n: round })} ")`, { timeout: 120000 });
    await dora.waitForSelector(`#g-phase:has-text("${L('Verstärken')}")`, { timeout: 60000 });
    for (const p of players) await p.waitForSelector(`button:has-text("${L('Befehle abgeben')}")`, { timeout: 60000 });
    for (const p of players) {
      await clickTerritory(p, '.map-territory.mine', true);
      await p.click(`button:has-text("${L('Befehle abgeben')}")`);
    }
    await dora.waitForSelector(`#g-phase:has-text("${L('Planung')}")`, { timeout: 60000 });
    for (const p of players) await p.waitForSelector(`button:has-text("${L('Befehle abgeben')}")`, { timeout: 60000 });
    for (const p of players) {
      await planAttack(p);
      await p.click(`button:has-text("${L('Befehle abgeben')}")`);
    }
    if (round === 3) break;
    // Bewegungsphase: niemand verschiebt.
    await dora.waitForSelector(`#g-phase:has-text("${L('Truppen verschieben')}")`, { timeout: 300000 });
    for (const p of players) await p.waitForSelector(`button:has-text("${L('Befehle abgeben')}")`, { timeout: 60000 });
    for (const p of players) await p.click(`button:has-text("${L('Befehle abgeben')}")`);
  }
  // Siegesfeier: Konfetti und Banner, bevor die Auswertung aufgeht
  await dora.waitForSelector('.victory-banner', { timeout: 300000 });
  await dora.waitForTimeout(1600);
  await shot(dora, 'siegesfeier');
  await dora.waitForSelector('.summary-dialog[open]', { timeout: 300000 });
  await dora.waitForTimeout(500);
  const hit = await dora.locator('.sum-chart .sum-hit').first().boundingBox();
  await dora.mouse.move(hit.x + hit.width * 0.55, hit.y + hit.height / 2);
  await dora.waitForTimeout(300);
  await shot(dora, 'auswertung');
  await dora.locator('.sum-rambos').scrollIntoViewIfNeeded();
  await dora.waitForTimeout(200);
  await dora.locator('.sum-rambos').screenshot({ path: path.join(OUT, 'rambos.jpg'), type: 'jpeg', quality: 82 });

  // Rangliste des Abends aus der Auswertung heraus
  await dora.click(`.summary-dialog button:has-text("${L('Rangliste des Abends')}")`);
  await dora.waitForSelector('.lb-dialog[open] .lb-table');
  await dora.waitForTimeout(300);
  await shot(dora, 'rangliste');
  await dora.click(`.lb-dialog .lb-tabs button:has-text("${L('Ewige Bestenliste')}")`);
  await dora.waitForSelector('.lb-dialog[open] .lb-title.lb-map');
  await dora.waitForTimeout(300);
  await shot(dora, 'bestenliste');

  // KI-Gegner: im Admin-Panel freigeben, dann setzt Gustav drei KI-Feldherren
  // auf freie Plätze und spielt gegen sie.
  const overview = await (await fetch(`${BASE}/api/admin/overview`, { headers: { 'X-Admin-Password': ADMIN } })).json();
  await fetch(`${BASE}/api/admin/settings`, {
    method: 'POST',
    headers: { 'X-Admin-Password': ADMIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...overview.settings, allowBots: true }),
  });
  const kiTisch = await api('/api/sessions', { name: X('Gegen die KI', 'Against the AI') });
  const gustav = await newPage();
  await gustav.goto(`${BASE}/s/${kiTisch.id}`);
  await gustav.waitForSelector(`text=${L('Dem Feldherrentisch beitreten')}`);
  await gustav.fill('input', 'Gustav');
  await gustav.click('button[type=submit]');
  await gustav.waitForSelector('#seats');
  await gustav.click('#seats li:nth-child(1) button');
  await gustav.waitForTimeout(200);
  for (const [i, level] of [[2, 'amok'], [3, 'herausfordernd'], [4, 'spaziergang']]) {
    await gustav.selectOption(`#seats li:nth-child(${i}) select.bot-select`, level);
    await gustav.waitForSelector(`#seats li:nth-child(${i}).bot`);
  }
  await gustav.click(`button:has-text("${L('Bereit')}")`);
  await gustav.waitForTimeout(400);
  await shot(gustav, 'ki-lobby');
  await gustav.click(`button:has-text("${L('Partie starten')}")`);
  await gustav.waitForSelector('.game .army-count');
  await gustav.click(`button:has-text("${L('Befehle abgeben')}")`);
  await gustav.waitForSelector('.gate-card:not([hidden]) .confirm-button');
  await confirmAll([gustav]);
  await gustav.waitForSelector(`#g-phase:has-text("${L('Verstärken')}")`);
  await gustav.waitForSelector(`button:has-text("${L('Befehle abgeben')}")`);
  await clickTerritory(gustav, '.map-territory.mine', true);
  await gustav.click(`button:has-text("${L('Befehle abgeben')}")`);
  await gustav.waitForSelector('.gate-card:not([hidden]) .confirm-button');
  await confirmAll([gustav]);
  await gustav.waitForSelector(`#g-phase:has-text("${L('Planung')}")`);
  await gustav.waitForSelector(`button:has-text("${L('Befehle abgeben')}")`);
  await planAttack(gustav);
  await gustav.waitForTimeout(400);
  await shot(gustav, 'ki-partie');

  // Spielstände: Gustav unterbricht die Partie (⏸ neben der Uhr). Alle landen
  // in der Lobby, die Partie steht unter „Gespeicherte Partien“.
  gustav.once('dialog', (d) => d.accept());
  await gustav.click('.pause-btn');
  await gustav.waitForSelector('.saves .save');
  await gustav.waitForTimeout(400);
  await shot(gustav, 'spielstaende');

  // Karten Deutschland, Saarland und Mainzweiler: Geheime Mission mit KI-Gegnern, die
  // Kartenmission ist aufgeklappt und ihre Gebiete leuchten. Für die Bilder
  // sind nur Kartenmissionen erlaubt.
  {
    const ov = await (await fetch(`${BASE}/api/admin/overview`, { headers: { 'X-Admin-Password': ADMIN } })).json();
    const rules = { ...ov.settings.rules, missions: { ...ov.settings.rules.missions, territories: false, strong: false, continents: false, destroy: false, noMap: false } };
    await fetch(`${BASE}/api/admin/settings`, {
      method: 'POST',
      headers: { 'X-Admin-Password': ADMIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...ov.settings, rules }),
    });
  }
  for (const [mapId, name, bots, file] of [
    ['deutschland', 'Hanna', ['amok', 'herausfordernd', 'spaziergang', 'herausfordernd', 'amok'], 'karte-deutschland'],
    ['saarland', 'Jakob', ['herausfordernd', 'amok', 'spaziergang'], 'karte-saarland'],
    ['mainzweiler', 'Adrian', ['herausfordernd', 'amok', 'spaziergang', 'herausfordernd', 'amok'], 'karte-mainzweiler'],
  ]) {
    const tisch = await api('/api/sessions', { name: X(`Partie ${mapId}`, `Game ${mapId}`) });
    const p = await newPage();
    await p.goto(`${BASE}/s/${tisch.id}`);
    await p.waitForSelector(`text=${L('Dem Feldherrentisch beitreten')}`);
    await p.fill('input', name);
    await p.click('button[type=submit]');
    await p.waitForSelector('#seats');
    await p.click('#seats li:nth-child(1) button');
    await p.waitForTimeout(200);
    await p.selectOption('#map-select select', mapId);
    await p.waitForSelector(`#map-title:has-text("${{ deutschland: X('Deutschland', 'Germany'), saarland: 'Saarland', mainzweiler: 'Mainzweiler' }[mapId]}")`);
    await p.selectOption('#variant select', 'mission');
    for (const [i, level] of bots.entries()) {
      await p.selectOption(`#seats li:nth-child(${i + 2}) select.bot-select`, level);
      await p.waitForSelector(`#seats li:nth-child(${i + 2}).bot`);
    }
    await p.click(`button:has-text("${L('Bereit')}")`);
    await p.waitForTimeout(400);
    await p.click(`button:has-text("${L('Partie starten')}")`);
    await p.waitForSelector('.game .army-count');
    await p.click(`button:has-text("${L('Befehle abgeben')}")`);
    await p.waitForSelector('.gate-card:not([hidden]) .confirm-button');
    await confirmAll([p]);
    await p.waitForSelector(`#g-phase:has-text("${L('Verstärken')}")`);
    await p.waitForSelector(`button:has-text("${L('Befehle abgeben')}")`);
    await clickTerritory(p, '.map-territory.mine', true);
    await p.click(`button:has-text("${L('Befehle abgeben')}")`);
    await p.waitForSelector('.gate-card:not([hidden]) .confirm-button');
    await confirmAll([p]);
    await p.waitForSelector(`#g-phase:has-text("${L('Planung')}")`);
    await p.waitForSelector(`button:has-text("${L('Befehle abgeben')}")`);
    await planAttack(p);
    // Kartenfenster einklappen, damit der Süden zu sehen ist
    await p.keyboard.press('k');
    await p.click('.bar-mission');
    await p.waitForTimeout(400);
    await shot(p, file);
  }

  // Nebel des Krieges: Ida spielt auf der Erde gegen drei KI-Gegner und sieht
  // fremde Armeen nur an ihren eigenen Grenzen.
  {
    const tisch = await api('/api/sessions', { name: X('Im Nebel', 'In the fog') });
    const p = await newPage();
    await p.goto(`${BASE}/s/${tisch.id}`);
    await p.waitForSelector(`text=${L('Dem Feldherrentisch beitreten')}`);
    await p.fill('input', 'Ida');
    await p.click('button[type=submit]');
    await p.waitForSelector('#seats');
    await p.click('#seats li:nth-child(1) button');
    await p.waitForTimeout(200);
    await p.check(`#variant label:has-text("${L('Nebel des Krieges')}") input`);
    await p.waitForSelector(`#variant p:has-text("${L('im Nebel des Krieges')}"), #variant .hint:has-text("${L('Nebel des Krieges')}")`);
    for (const [i, level] of [[2, 'amok'], [3, 'herausfordernd'], [4, 'spaziergang']]) {
      await p.selectOption(`#seats li:nth-child(${i}) select.bot-select`, level);
      await p.waitForSelector(`#seats li:nth-child(${i}).bot`);
    }
    await p.click(`button:has-text("${L('Bereit')}")`);
    await p.waitForTimeout(400);
    await p.click(`button:has-text("${L('Partie starten')}")`);
    await p.waitForSelector('.game .army-count');
    await p.click(`button:has-text("${L('Befehle abgeben')}")`);
    await p.waitForSelector('.gate-card:not([hidden]) .confirm-button');
    await confirmAll([p]);
    await p.waitForSelector(`#g-phase:has-text("${L('Verstärken')}")`);
    await p.waitForSelector(`button:has-text("${L('Befehle abgeben')}")`);
    await clickTerritory(p, '.map-territory.mine', true);
    await p.click(`button:has-text("${L('Befehle abgeben')}")`);
    await p.waitForSelector('.gate-card:not([hidden]) .confirm-button');
    await confirmAll([p]);
    await p.waitForSelector(`#g-phase:has-text("${L('Planung')}")`);
    await p.waitForSelector(`button:has-text("${L('Befehle abgeben')}")`);
    await planAttack(p);
    await p.keyboard.press('k');
    await p.waitForTimeout(400);
    await shot(p, 'nebel');
  }

  await browser.close();
  console.log('Screenshots in', OUT);
})();
