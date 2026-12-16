// Walks a whole evening on two phones. Usage: node tools/walk.js <baseUrl> <shotsDir>
// Needs Playwright (npm i playwright). Serve the folder first: python3 -m http.server 8765
// The walk never talks to the real Supabase: it fakes the two database functions in memory,
// so the real js/backend.js and js/store.js code runs, and two phones share one kitchen.
const { chromium } = require('playwright'); const fs = require('fs');
const base = process.argv[2] || 'http://localhost:8765/', shots = process.argv[3] || 'shots';
fs.mkdirSync(shots, { recursive: true });
const problems = [];
const DAY = '2026-12-16';
const T = (hhmm) => new Date(`${DAY}T${hhmm}:00`);
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

/* fake Supabase: one in-memory table of kitchens */
const kitchens = {};
async function fakeBackend(ctx) {
  await ctx.route('**/js/config.js', r => r.fulfill({ contentType: 'application/javascript', body: 'window.SUNDAY_CONFIG = {supabaseUrl: "https://fake.supabase.co", supabaseKey: "fake-anon-key-for-the-walk-only"};' }));
  await ctx.route('https://fake.supabase.co/**', async r => {
    const name = r.request().url().split('/rpc/')[1];
    const body = JSON.parse(r.request().postData() || '{}');
    if (name === 'sunday_get') return r.fulfill({ contentType: 'application/json', body: JSON.stringify(kitchens[body.p_code] || null) });
    if (name === 'sunday_put') { kitchens[body.p_code] = body.p_data; return r.fulfill({ status: 204, body: '' }); }
    return r.fulfill({ status: 404, body: '{}' });
  });
}

async function phone(cfg) {
  const tag = `${cfg.name}-${cfg.scheme}-${cfg.standalone ? 'app' : 'web'}`;
  const br = cfg.browser;
  const ctx = await br.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: cfg.scheme, serviceWorkers: 'block', userAgent: IPHONE });
  if (cfg.backend) await fakeBackend(ctx);
  await ctx.addInitScript((st) => { if (st) Object.defineProperty(navigator, 'standalone', { get: () => true }); }, !!cfg.standalone);
  const page = await ctx.newPage();
  await page.clock.install({ time: cfg.time || T('15:30') });
  const note = (m) => problems.push(`[${tag}] ${m}`);
  page.on('pageerror', e => note('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) note('console: ' + m.text()); });
  page.on('response', r => { if (r.status() >= 400 && !/\/plans\/\d{4}-W\d{2}\.json$/.test(r.url())) note('http ' + r.status() + ' ' + r.url()); });
  page.on('dialog', d => d.accept());
  const check = async (label) => {
    await page.waitForTimeout(60);
    const r = await page.evaluate(() => {
      const de = document.documentElement, m = document.getElementById('main'), txt = document.body.innerText;
      const small = [...document.querySelectorAll('a, button, select, input:not([type=checkbox])')].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && (b.height < 43.5 || b.width < 43.5); }).map(e => (e.className || e.tagName) + ' ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height));
      const wide = [...document.querySelectorAll('body *')].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && (b.right > innerWidth + 1 || b.left < -1); }).slice(0, 3).map(e => e.tagName + '.' + e.className);
      const bad = txt.match(/.{0,30}(undefined|NaN|\[object|null\b|Invalid Date).{0,30}/);
      const caps = [...document.querySelectorAll('h1,h2,.eyebrow,label')].filter(e => getComputedStyle(e).textTransform === 'uppercase').length;
      const heavy = [...document.querySelectorAll('body *')].filter(e => Number(getComputedStyle(e).fontWeight) > 700).length;
      return { over: de.scrollWidth > innerWidth + 1, wide, bad: bad ? bad[0] : '', dash: /[—–]/.test(txt), dot: /·/.test(txt), small: small.slice(0, 4), empty: m.innerText.trim().length < 5, shell: de.classList.contains('shell'), caps, heavy, pops: document.querySelectorAll('main .btn.pop').length };
    });
    if (r.over || r.wide.length) note(`${label}: horizontal overflow ${r.wide.join(' | ')}`);
    if (r.bad) note(`${label}: bad text "${r.bad}"`);
    if (r.dash) note(`${label}: dash in text`);
    if (r.dot) note(`${label}: middle dot in text`);
    if (r.small.length) note(`${label}: small targets ${r.small.join(' | ')}`);
    if (r.empty) note(`${label}: empty screen`);
    if (r.caps) note(`${label}: all-caps label`);
    if (r.heavy) note(`${label}: font weight above 700`);
    if (r.pops > 1) note(`${label}: ${r.pops} main actions on one screen`);
    if (r.shell !== !!cfg.standalone) note(`${label}: shell class wrong`);
    return r;
  };
  const snap = async (name) => { await page.waitForTimeout(450); await page.screenshot({ path: `${shots}/${tag}-${name}.png`, fullPage: !cfg.standalone }); };
  const text = () => page.locator('main').innerText();
  const tick = async (ms) => { await page.clock.runFor(ms); await page.waitForTimeout(80); };
  return { page, ctx, note, check, snap, text, tick, tag };
}

async function looks(browser, scheme, standalone) {
  // one phone, no sharing: every screen in one colour scheme and layout
  const A = await phone({ browser, name: 'look', scheme, standalone });
  const { page, check, snap, text, tick, note } = A;
  await page.goto(base); await page.waitForSelector('.hero');
  await check('tonight first open'); await snap('tonight');
  await page.fill('#f-name', 'Sam'); await page.click('form[data-form=name] button'); await check('name saved');
  if (!/Good afternoon, Sam/.test(await text())) note('greeting does not use the name');
  await page.goto(base + '#/shop'); await page.waitForSelector('[data-act=shop]'); await check('shop'); await snap('shop');
  await page.goto(base + '#/me'); await page.waitForSelector('form[data-form=name]'); await check('me'); await snap('me');
  await page.goto(base + '#/'); await page.waitForSelector('[data-act=start]');
  await page.click('[data-act=start]'); await page.waitForSelector('.now'); await check('cooking'); await snap('cooking');
  for (let i = 0; i < 4; i++) { await tick(4 * 60000); await page.click('[data-act=next]'); }
  await check('cooking with hands-off running'); await snap('cooking-running');
  await page.goto(base + '?date=2026-12-17'); await page.waitForSelector('.hero'); await check('no dinner');
  if (!/No dinner planned/.test(await text())) note('no-dinner day does not say so'); await snap('no-dinner');
  await A.ctx.close();
}

async function evening(browser) {
  // two phones in one kitchen, a whole evening
  const A = await phone({ browser, name: 'yazan', scheme: 'light', backend: true });
  const B = await phone({ browser, name: 'anna', scheme: 'dark', backend: true, standalone: true });
  const pa = A.page, pb = B.page;
  await pa.goto(base); await pa.waitForSelector('#f-name');
  await pa.fill('#f-name', 'Yazan'); await pa.click('form[data-form=name] button');
  await pa.goto(base + '#/me'); await pa.click('[data-act=kitchen-new]'); await A.check('kitchen made');
  const link = await pa.evaluate(() => Store.kitchen().link);
  if (!/#k=[a-f0-9]{36}$/.test(link)) A.note('kitchen link looks wrong: ' + link);
  await A.tick(1000);
  if (!/Live/.test(await A.text())) A.note('me screen does not say Live after making a kitchen');
  await A.snap('me-shared');

  // Anna opens the link
  // Anna pastes the link inside her home-screen app (iPhone keeps that storage apart from Safari)
  await pb.goto(base + '#/me'); await pb.waitForSelector('#f-join');
  await pb.fill('#f-join', 'not a link'); await pb.click('form[data-form=join] button');
  if (await pb.evaluate(() => Store.kitchen().code)) B.note('joined with a bad link');
  await pb.fill('#f-join', link); await pb.click('form[data-form=join] button');
  await B.tick(1000); await B.check('joined');
  await pb.fill('#f-name', 'Anna'); await pb.click('form[data-form=name] button');
  // opening the link straight in a browser also works, and the code leaves the address bar
  const C = await phone({ browser, name: 'linkopen', scheme: 'light', backend: true });
  await C.page.goto(link.replace(/^https?:\/\/[^/]+\/[^#]*/, base)); await C.page.waitForSelector('.hero');
  if (/k=/.test(C.page.url())) C.note('kitchen code left in the address bar');
  if (!(await C.page.evaluate(() => Store.kitchen().code))) C.note('opening the link did not join');
  await C.ctx.close();
  await B.tick(1000);
  if (!(await pb.evaluate(() => Store.kitchen().code))) B.note('did not join the kitchen');

  // Anna ticks two shop items, Yazan sees them with her name
  await pb.goto(base + '#/shop'); await pb.waitForSelector('[data-act=shop]');
  await pb.locator('[data-act=shop]').nth(0).check(); await pb.locator('[data-act=shop]').nth(1).check();
  await B.tick(1000);
  await pa.goto(base + '#/shop'); await pa.waitForSelector('[data-act=shop]'); await A.tick(6000);
  const aChecked = await pa.locator('[data-act=shop]:checked').count();
  if (aChecked !== 2) A.note(`shop ticks did not arrive: ${aChecked} of 2`);
  if (!/Anna/.test(await A.text())) A.note('shop does not show who ticked');
  await A.check('shop shared'); await A.snap('shop-shared');
  // both untick/tick at the same moment on different items: both survive
  await pa.locator('[data-act=shop]').nth(2).check(); await pb.locator('[data-act=shop]').nth(3).check();
  await A.tick(6000); await B.tick(6000); await A.tick(6000);
  const both = [await pa.locator('[data-act=shop]:checked').count(), await pb.locator('[data-act=shop]:checked').count()];
  if (both[0] !== 4 || both[1] !== 4) A.note(`ticks at the same moment got lost: Yazan sees ${both[0]}, Anna sees ${both[1]} of 4`);

  // 16:30 Yazan picks 19:00 tonight and ticks a do-ahead step; Anna sees both
  await pa.clock.setSystemTime(T('16:30')); await pb.clock.setSystemTime(T('16:30'));
  await pa.goto(base + '#/'); await pa.waitForSelector('[data-act=target]');
  await pa.selectOption('[data-act=target]', '19:00');
  await pa.locator('[data-act=ahead]').first().check();
  await A.tick(1000);
  await pb.goto(base + '#/'); await pb.waitForSelector('[data-act=target]'); await B.tick(6000);
  if (await pb.inputValue('[data-act=target]') !== '19:00') B.note('dinner time did not sync');
  if (!(await pb.locator('[data-act=ahead]').first().isChecked())) B.note('do-ahead tick did not sync');
  await B.check('tonight shared'); await B.snap('tonight-shared');

  // Anna starts cooking, Yazan's phone switches to the cooking view
  await pb.click('[data-act=start]'); await pb.waitForSelector('.now'); await B.tick(1000);
  await A.tick(6000);
  if (!(await pa.locator('.now').count())) A.note('cooking did not start on the other phone');
  // both tap Done on the same step at the same moment: it moves on once
  const stepA = await pa.locator('.now .step').innerText();
  await Promise.all([pa.click('[data-act=next]'), pb.click('[data-act=next]')]);
  await A.tick(6000); await B.tick(6000); await A.tick(6000);
  const n1 = await pa.evaluate(() => document.querySelector('.pace-r .muted').innerText), n2 = await pb.evaluate(() => document.querySelector('.pace-r .muted').innerText);
  if (n1 !== 'Step 2 of 8' || n2 !== 'Step 2 of 8') A.note(`double tap skipped a step: Yazan ${n1}, Anna ${n2} (was on "${stepA}")`);

  // walk the rest of the evening on Yazan's phone; Anna follows
  const seen = new Set();
  for (let i = 0; i < 12; i++) {
    if (await pa.locator('.done-card').count()) break;
    const t = await A.text();
    if (/Running alongside/.test(t)) seen.add('running');
    if (/First wait for/.test(t)) seen.add('gate');
    if (/ahead of plan|behind plan|Right on time/.test(t)) seen.add('pace');
    if (i === 3) await A.snap('cooking-mid');
    await A.tick(2 * 60000);
    await pa.click('[data-act=next]');
  }
  for (const s of ['running', 'gate', 'pace']) if (!seen.has(s)) A.note(`never saw the ${s} state while cooking`);
  if (!(await pa.locator('.done-card').count())) A.note('never reached "Dinner is ready"');
  await A.check('done'); await A.snap('done');
  await B.tick(6000);
  if (!(await pb.locator('.done-card').count())) B.note('Anna did not see dinner ready');
  // undo goes back one step on both phones
  await pa.click('[data-act=undo]'); await A.tick(1000); await B.tick(6000);
  if (!(await pb.locator('.now').count())) B.note('undo did not reach the other phone');
  await B.check('after undo');

  await A.ctx.close(); await B.ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  for (const scheme of ['light', 'dark']) for (const st of [false, true]) await looks(browser, scheme, st);
  await evening(browser);
  await browser.close();
  if (problems.length) { console.log(problems.join('\n')); console.log(`\n${problems.length} problem(s)`); process.exit(1); }
  console.log('walk ok, screenshots in ' + shots);
})().catch(e => { console.error(e); process.exit(1); });
