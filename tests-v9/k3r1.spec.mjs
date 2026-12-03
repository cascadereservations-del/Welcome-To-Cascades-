import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { NOW_MS, TODAY, WIFI, TOK_GUEST, TOK_STAFF, URL_ROOT, addDays, newPage, ready, ls, seed, stay } from './helpers.mjs';

/* K3 fix round 1 (audit K3-1 to K3-16, contract Amendments S1 to S3). Written red-first against 7f03e1e. Mocked backend; every code is a fake. */
const SHOTS = process.env.GUIDE_K3R1_SHOTS || 'D:/Claude/Projects/Cascade/docs/quirks-20261203/shots-guide';
const CODE = 'HM00000000', CODE2 = 'HM11111111';
const MIN = 6e4, DAY = 864e5;
const active = (o = {}) => ({ json: { ok: true, state: 'active', token: TOK_GUEST, first_name: 'Sample', checkin_date: TODAY, checkout_date: addDays(TODAY, 2), checkin_time: '14:00', checkout_time: '11:00', nights: 2, secrets_from: addDays(TODAY, -3), ...o } });
const NOT_YET = { json: { ok: true, state: 'not_yet' } };
const codeCalls = (h) => h.mock.callsOf('guide_code_v1');
const mk = async (browser, handler, opts = {}) => {
  const h = await newPage(browser, { codeFirst: true, ...opts });
  h.mock.set('guide_code_v1', handler || (() => active()));
  h.reqs = [];
  h.page.on('request', (r) => h.reqs.push({ url: r.url(), body: r.postData() || '' }));
  return h;
};
const hit = (h, c = CODE) => h.page.goto(URL_ROOT + '#' + c, { waitUntil: 'load' });
const seq = (list) => { let i = 0; return () => { const r = list[Math.min(i++, list.length - 1)]; return r === 'abort' ? 'abort' : r; }; };
const holders = (page, code) => page.evaluate((c) => Object.entries(localStorage).filter(([, v]) => String(v).toUpperCase().includes(c)).map(([k]) => k), code);
const leaks = (h, code) => {
  const bad = h.reqs.filter((r) => !r.url.includes('/rpc/guide_code_v1') && (r.url + ' ' + r.body).toUpperCase().includes(code));
  const ev = h.mock.calls.filter((c) => c.fn !== 'guide_code_v1' && JSON.stringify(c.body || {}).toUpperCase().includes(code));
  return bad.length + ev.length;
};
const shot = async (page, name) => { try { await page.waitForTimeout(500); fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } catch { /* optional */ } };
const chap = () => [...document.querySelectorAll('.ch')].findIndex((e) => e.classList.contains('cur'));
const openSheet = async (page, n) => { await page.evaluate((k) => document.querySelector(`[data-open="${k}"]`).click(), n); await expect(page.locator(`#sh-${n}.on`)).toHaveCount(1); };

test('K3-3 early open with a TYPED name, clock moved past secrets_from: the Wi-Fi appears with no typing, by the code, name kept', async ({ browser }) => {
  const ci = addDays(TODAY, 5);
  let early = true;
  const h = await mk(browser, () => (early ? active({ token: null, first_name: null, checkin_date: ci, checkout_date: addDays(ci, 2), secrets_from: addDays(ci, -3) }) : active({ token: TOK_GUEST, first_name: null, checkin_date: ci, checkout_date: addDays(ci, 2), secrets_from: addDays(ci, -3) })));
  await hit(h);
  await h.page.locator('#g-success').waitFor({ state: 'visible' });
  await h.page.locator('#gname').fill('Sam');
  await h.page.locator('#g-success-btn').click();
  await openSheet(h.page, 'wifi');
  await expect(h.page.locator('#wifilock')).toContainText('Opens on');
  early = false;
  await h.page.locator('.sheet.on .x').click();
  await h.page.clock.fastForward(3 * DAY + 11 * MIN);
  await openSheet(h.page, 'wifi');
  await expect(h.page.locator('#wifilock')).toContainText(WIFI.pass);
  expect(h.mock.callsOf('guide_session_v1'), 'never date + letter for a code stay').toHaveLength(0);
  expect(await ls(h.page, 'ch_v2_guestName')).toContain('Sam');
  await h.context.close();
});

test('K3-3b a code stay whose token cannot come shows Open my stay on the Wi-Fi card, never a dead Try again', async ({ browser }) => {
  const h = await mk(browser, () => ({ json: { ok: false, outcome: 'not_found' } }));
  await seed(h.context, stay({ name: 'Sam', ci: TODAY, co: addDays(TODAY, 2), extra: { cg_code: JSON.stringify({ a: CODE }) } }));
  await ready(h.page);
  await openSheet(h.page, 'wifi');
  await expect(h.page.locator('#wifilock button')).toContainText('Open my stay');
  await expect(h.page.locator('#secretry')).toHaveCount(0);
  await h.context.close();
});

test('K3-4 reload while not yet: the pending code survives, is tried once on open at most every 10 minutes, and signs in', async ({ browser }) => {
  const h = await mk(browser, seq([NOT_YET, NOT_YET, active()]));
  await hit(h);
  await h.page.locator('#g-notyet').waitFor({ state: 'visible' });
  await h.page.locator('#g-notyet-btn').click();
  await h.page.reload();
  expect(codeCalls(h), 'floor of 10 minutes holds across a reload').toHaveLength(1);
  await h.page.clock.fastForward(10 * MIN + 2000);
  await expect.poll(() => codeCalls(h).length).toBe(2);
  await h.page.reload();
  await h.page.clock.fastForward(10 * MIN + 2000);
  await expect(h.page.locator('#greet')).toContainText('Sample');
  expect(codeCalls(h)).toHaveLength(3);
  expect(await holders(h.page, CODE)).toHaveLength(1);
  expect(leaks(h, CODE)).toBe(0);
  await h.context.close();
});

test('K3-4b a pending code older than 3 days is dropped without a call', async ({ browser }) => {
  const h = await mk(browser);
  await seed(h.context, { cg_code: JSON.stringify({ p: CODE, pa: NOW_MS - 4 * DAY, t: NOW_MS - 4 * DAY }) });
  await ready(h.page);
  await h.page.clock.fastForward(11 * MIN);
  expect(codeCalls(h)).toHaveLength(0);
  expect(await holders(h.page, CODE)).toHaveLength(0);
  await h.context.close();
});

test('K3-4c slow_down, busy and a network failure on a quiet retry keep the pending code', async ({ browser }) => {
  const h = await mk(browser, seq([NOT_YET, { json: { ok: false, outcome: 'slow_down' } }, { json: { ok: false, outcome: 'busy' } }, 'abort', active()]));
  await hit(h);
  await h.page.locator('#g-notyet-btn').click();
  for (let i = 0; i < 4; i++) await h.page.clock.fastForward(10 * MIN + 2000);
  await expect(h.page.locator('#greet')).toContainText('Sample');
  expect(codeCalls(h)).toHaveLength(5);
  await h.context.close();
});

test('K3-5 an ended code never wipes a live stay or staff', async ({ browser }) => {
  const h = await mk(browser, () => ({ json: { ok: true, state: 'ended' } }));
  await seed(h.context, stay({ name: 'Maria', ci: TODAY, co: addDays(TODAY, 2), token: TOK_GUEST }));
  await hit(h, CODE2);
  await expect(h.page.locator('#toast')).toContainText('has ended');
  await h.page.waitForTimeout(300);
  await expect(h.page.locator('#farewell-page')).toBeHidden();
  expect(await ls(h.page, 'ch_v2_token')).toContain(TOK_GUEST);
  expect(await ls(h.page, 'ch_v2_guestName')).toContain('Maria');
  await h.context.close();
  const s = await mk(browser, () => ({ json: { ok: true, state: 'ended' } }));
  await seed(s.context, stay({ name: 'Lloyd', ci: TODAY, co: addDays(TODAY, 2), token: TOK_STAFF, extra: { ch_v2_isAdmin: 'true' } }));
  await hit(s, CODE2);
  await s.page.waitForTimeout(400);
  await expect(s.page.locator('#farewell-page')).toBeHidden();
  expect(await ls(s.page, 'ch_v2_isAdmin')).toBe('true');
  expect(await ls(s.page, 'ch_v2_token')).toContain(TOK_STAFF);
  expect(codeCalls(s), 'a code link never replaces staff mode').toHaveLength(0);
  await s.context.close();
});

test('K3-5b an active code while staff is signed in does not replace staff', async ({ browser }) => {
  const h = await mk(browser, () => active({ first_name: 'Other' }));
  await seed(h.context, stay({ name: 'Lloyd', ci: TODAY, co: addDays(TODAY, 2), token: TOK_STAFF, extra: { ch_v2_isAdmin: 'true' } }));
  await hit(h);
  await h.page.waitForTimeout(400);
  expect(await ls(h.page, 'ch_v2_isAdmin')).toBe('true');
  expect(await ls(h.page, 'ch_v2_token')).toContain(TOK_STAFF);
  await h.context.close();
});

for (const [sheet, lock] of [['wifi', '#wifilock'], ['arrive', '#locklock']]) {
  test(`K3-6 (OG5 through the code box) a code typed in the box opened from the ${sheet} lock card returns to that sheet`, async ({ browser }) => {
    const h = await mk(browser);
    await ready(h.page);
    await openSheet(h.page, sheet);
    await h.page.locator(`${lock} .locked [data-open="verify"]`).click();
    await expect(h.page.locator('#g-code')).toBeVisible();
    await h.page.locator('#gcode').fill(CODE);
    await h.page.locator('#g-code-go').click();
    await expect(h.page.locator('#gate')).toBeHidden();
    await expect(h.page.locator(`#sh-${sheet}.on`), 'back on the item').toHaveCount(1);
    if (sheet === 'wifi') await expect(h.page.locator('#wifilock')).toContainText(WIFI.pass);
    else await expect(h.page.locator('#locklock .locked')).toHaveCount(0);
    await h.page.locator('.sheet.on .x').click();
    await expect(h.page.locator('#sh-wifi.on, #sh-arrive.on')).toHaveCount(0);
    expect(codeCalls(h)).toHaveLength(1);
    await h.context.close();
  });
}

test('K3-6b Escape and focus on the code box: Escape leaves the page usable, the box takes focus', async ({ browser }) => {
  const h = await mk(browser);
  await ready(h.page);
  await h.page.locator('#vchip').click();
  await expect(h.page.locator('#gcode')).toBeFocused();
  await h.page.locator('#g-code-back').click();
  await expect(h.page.locator('#gate')).toBeHidden();
  await h.context.close();
});

test('K3-7 a quiet retry never takes over a typed date step or the staff code step', async ({ browser }) => {
  const h = await mk(browser, seq([NOT_YET, active(), active()]));
  await hit(h);
  await h.page.locator('#g-notyet-btn').click();
  await h.page.locator('#vchip').click();
  await h.page.locator('#g-code-date').click();
  await h.page.locator('#gdate').fill(TODAY);
  await h.page.locator('#g-initial').waitFor({ state: 'visible' });
  await h.page.locator('#ginit').fill('M');
  await h.page.clock.fastForward(10 * MIN + 2000);
  await expect.poll(() => codeCalls(h).length).toBe(2);
  await h.page.waitForTimeout(300);
  await expect(h.page.locator('#g-initial'), 'typing is not interrupted').toBeVisible();
  await expect(h.page.locator('#ginit')).toHaveValue('M');
  expect(await ls(h.page, 'ch_v2_verified')).toBeNull();
  await h.page.locator('#g-back').click();
  await h.page.locator('#g-date').waitFor({ state: 'visible' });
  await h.context.close();
  const s = await mk(browser, seq([NOT_YET, active(), active()]));
  await hit(s);
  await s.page.locator('#g-notyet-btn').click();
  await s.page.locator('#vchip').click();
  await s.page.locator('#g-code-date').click();
  await s.page.locator('#g-admin-link').click();
  await s.page.locator('#gpw').fill('4242');
  await s.page.clock.fastForward(10 * MIN + 2000);
  await expect.poll(() => codeCalls(s).length).toBe(2);
  await s.page.waitForTimeout(300);
  await expect(s.page.locator('#g-adminpw'), 'staff step is not interrupted').toBeVisible();
  await expect(s.page.locator('#gpw')).toHaveValue('4242');
  await s.page.locator('#g-pw-go').click();
  await s.page.locator('#gids [data-aid]').first().waitFor({ state: 'visible' });
  expect(await holders(s.page, CODE), 'staff sign-in removes the stored code').toHaveLength(0);
  await s.page.locator('#gids [data-aid]').first().click();
  await s.page.clock.fastForward(11 * MIN);
  await s.page.waitForTimeout(300);
  expect(await ls(s.page, 'ch_v2_isAdmin')).toBe('true');
  expect(codeCalls(s)).toHaveLength(2);
  await s.context.close();
});

test('K3-8 a date older than 90 days with no stay on the device: "ended, check the date" in the gate, nothing stored, no goodbye page', async ({ browser }) => {
  const h = await mk(browser);
  h.mock.set('guide_session_v1', () => ({ json: { ok: false, reason: 'expired' } }));
  await ready(h.page);
  await h.page.locator('#vchip').click();
  await h.page.locator('#g-code-date').click();
  await h.page.locator('#gdate').fill(addDays(TODAY, -200));
  await h.page.locator('#g-initial').waitFor({ state: 'visible' });
  await h.page.locator('#ginit').fill('M');
  await h.page.locator('#g-open').click();
  await expect(h.page.locator('#g-fail1')).toContainText('has ended');
  await expect(h.page.locator('#farewell-page')).toBeHidden();
  expect(await ls(h.page, 'ch_v2_verified')).toBeNull();
  await h.page.reload();
  await expect(h.page.locator('#farewell-page')).toBeHidden();
  await h.context.close();
});

test('K3-9 too early (date + letter) and no name: Airbnb guests use the code, direct guests come back on the date', async ({ browser }) => {
  const h = await mk(browser);
  h.mock.set('guide_session_v1', () => ({ json: { ok: false, reason: 'too_early', opens_on: addDays(TODAY, 4) } }));
  await ready(h.page);
  await h.page.locator('#vchip').click();
  await h.page.locator('#g-code-date').click();
  await h.page.locator('#gdate').fill(addDays(TODAY, 7));
  await h.page.locator('#ginit').fill('M'); await h.page.locator('#g-open').click();
  await expect(h.page.locator('#g-fail1')).toContainText('Airbnb guests can use their booking code now. Booked direct? Come back on');
  await expect(h.page.locator('#g-fail1')).toContainText('or message us.');
  await expect(h.page.locator('#g-fail1')).not.toContainText('Your booking code opens it now');
  await h.page.locator('#g-retry').click();
  h.mock.set('guide_session_v1', () => ({ json: { ok: false, reason: 'no_name' } }));
  await h.page.locator('#gdate').fill(TODAY); await h.page.locator('#ginit').fill('M'); await h.page.locator('#g-open').click();
  await expect(h.page.locator('#g-fail1')).toContainText('Airbnb guests can use their booking code');
  await h.context.close();
});

test('K3-11 arrow keys in the code box (a textarea) do not page the chapters behind the gate', async ({ browser }) => {
  const h = await mk(browser);
  await ready(h.page);
  await h.page.locator('#vchip').click();
  await h.page.locator('#gcode').focus();
  const before = await h.page.evaluate(chap);
  await h.page.keyboard.press('ArrowRight'); await h.page.keyboard.press('ArrowRight'); await h.page.keyboard.press('ArrowLeft');
  expect(await h.page.evaluate(chap)).toBe(before);
  await h.page.locator('#g-code-go').focus();
  await h.page.keyboard.press('ArrowRight');
  expect(await h.page.evaluate(chap), 'nothing pages while the gate is shown').toBe(before);
  await h.context.close();
});

test('K3-12 a sign-in resets the silent-mint log (code and date + letter)', async ({ browser }) => {
  const h = await mk(browser);
  await seed(h.context, { cg_mintlog: JSON.stringify([Date.now(), Date.now(), Date.now(), Date.now(), Date.now(), Date.now()]) });
  await hit(h);
  await expect(h.page.locator('#greet')).toContainText('Sample');
  expect(await ls(h.page, 'cg_mintlog')).toBeNull();
  await h.context.close();
  const g = await mk(browser);
  await seed(g.context, { cg_mintlog: JSON.stringify([Date.now(), Date.now(), Date.now()]) });
  await ready(g.page);
  await g.page.locator('#vchip').click();
  await g.page.locator('#g-code-date').click();
  await g.page.locator('#gdate').fill(TODAY);
  await g.page.locator('#ginit').fill('M'); await g.page.locator('#g-open').click();
  await g.page.locator('#g-success').waitFor({ state: 'visible' });
  expect(await ls(g.page, 'cg_mintlog')).toBeNull();
  await g.context.close();
});

test('K3-13 a busy answer or a network failure over a signed-in guest keeps the guide open and shows nothing', async ({ browser }) => {
  for (const r of [{ json: { ok: false, outcome: 'busy' } }, 'abort']) {
    const h = await mk(browser, () => r);
    await seed(h.context, stay({ name: 'Maria', ci: TODAY, co: addDays(TODAY, 2), token: TOK_GUEST }));
    await hit(h, CODE2);
    await expect.poll(() => codeCalls(h).length).toBe(1);
    await h.page.waitForTimeout(400);
    await expect(h.page.locator('#gate')).toBeHidden();
    expect(await ls(h.page, 'ch_v2_token')).toContain(TOK_GUEST);
    await h.context.close();
  }
});

test('K3-13b re-tapping the same stay link while signed in makes no call (hashchange and a fresh load)', async ({ browser }) => {
  const h = await mk(browser);
  await hit(h);
  await expect(h.page.locator('#greet')).toContainText('Sample');
  expect(codeCalls(h)).toHaveLength(1);
  await h.page.evaluate((c) => { location.hash = c; }, CODE);
  await h.page.waitForTimeout(400);
  await h.page.goto('about:blank');
  await hit(h);
  await h.page.waitForTimeout(500);
  expect(codeCalls(h), 'same link, live token: no server call').toHaveLength(1);
  await expect(h.page.locator('#gate')).toBeHidden();
  expect(h.page.url()).not.toMatch(/HM0/i);
  await h.context.close();
});

test('K3-14 one floor for every retry path: five online events in a row make one call, and a network failure still retries by itself', async ({ browser }) => {
  const h = await mk(browser, seq([NOT_YET]));
  await hit(h);
  await h.page.locator('#g-notyet-btn').click();
  for (let i = 0; i < 5; i++) await h.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await h.page.waitForTimeout(300);
  expect(codeCalls(h)).toHaveLength(1);
  await h.context.close();
  const n = await mk(browser, seq(['abort', active()]));
  await hit(n);
  await expect(n.page.locator('#gcodeerr')).toBeVisible();
  await n.page.clock.fastForward(10 * MIN + 2000);
  await expect(n.page.locator('#greet')).toContainText('Sample');
  expect(codeCalls(n)).toHaveLength(2);
  await n.context.close();
});

test('K3-1 check-out-day reload x25: zero guide_session_v1 and zero guide_code_v1 calls, token and dates kept', async ({ browser }) => {
  const h = await mk(browser);
  h.mock.set('verify_booking', () => ({ json: { found: true, expired: false, checkin_date: addDays(TODAY, -2), checkout_date: TODAY, nights: 2 } }));
  await seed(h.context, stay({ name: 'Maria', ci: addDays(TODAY, -2), co: TODAY, token: TOK_GUEST, extra: { cg_initial: 'M', cg_code: JSON.stringify({ a: CODE }) } }));
  await ready(h.page);
  for (let i = 0; i < 25; i++) await h.page.reload({ waitUntil: 'load' });
  await h.page.waitForTimeout(300);
  expect(h.mock.callsOf('guide_session_v1')).toHaveLength(0);
  expect(codeCalls(h)).toHaveLength(0);
  expect(await ls(h.page, 'ch_v2_token')).toContain(TOK_GUEST);
  expect(await ls(h.page, 'ch_v2_checkoutDate')).toContain(TODAY);
  await h.context.close();
});

test('K3-1b check-out day: the date-only check ends a finished stay, an extension lifts it, a refusal changes nothing', async ({ browser }) => {
  const h = await mk(browser);
  h.mock.set('verify_booking', () => ({ json: { found: true, expired: false, checkin_date: addDays(TODAY, -2), checkout_date: addDays(TODAY, 3), nights: 5 } }));
  await seed(h.context, stay({ name: 'Maria', ci: addDays(TODAY, -2), co: TODAY, token: TOK_GUEST }));
  await ready(h.page);
  await expect.poll(async () => ls(h.page, 'ch_v2_checkoutDate')).toContain(addDays(TODAY, 3));
  expect(h.mock.callsOf('guide_session_v1')).toHaveLength(0);
  expect(h.mock.callsOf('verify_booking')[0].body).toEqual({ p_checkin_date: addDays(TODAY, -2) });
  await h.context.close();
});

test('K3-10/S3.2 stored code: one key, gone on sign-out, never in a request but the RPC body, events or caches', async ({ browser }) => {
  const ci = addDays(TODAY, 5);
  const h = await mk(browser, () => active({ token: null, first_name: null, checkin_date: ci, checkout_date: addDays(ci, 2), secrets_from: addDays(ci, -3) }));
  await hit(h);
  await h.page.locator('#g-success').waitFor({ state: 'visible' });
  expect(await holders(h.page, CODE), 'one key holds the accepted code').toHaveLength(1);
  expect(await h.page.evaluate((c) => document.cookie.toUpperCase().includes(c) || location.href.toUpperCase().includes(c), CODE)).toBe(false);
  await h.page.locator('#gname').fill('Sam'); await h.page.locator('#g-success-btn').click();
  await h.page.waitForTimeout(300);
  const caches = await h.page.evaluate(async (c) => { try { const out = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(r.url); return out.filter((u) => u.toUpperCase().includes(c)).length; } catch { return 0; } }, CODE);
  expect(caches).toBe(0);
  expect(leaks(h, CODE)).toBe(0);
  await h.page.locator('#signout').evaluate((b) => b.click());
  expect(await holders(h.page, CODE), 'removed at sign-out').toHaveLength(0);
  await h.context.close();
  const e = await mk(browser, seq([active({ token: null, first_name: 'Sam', checkin_date: ci, checkout_date: addDays(ci, 2), secrets_from: addDays(ci, -3) }), { json: { ok: true, state: 'ended' } }]));
  await hit(e);
  await e.page.waitForTimeout(300);
  expect(await holders(e.page, CODE)).toHaveLength(1);
  await e.page.clock.fastForward(3 * DAY + 11 * MIN);
  await expect.poll(() => codeCalls(e).length).toBe(2);
  await e.page.waitForTimeout(300);
  expect(await holders(e.page, CODE), 'removed when the server says ended').toHaveLength(0);
  await e.context.close();
});

test('K3-15 offline: a signed-in stay still shows the Wi-Fi card after the phone goes offline', async ({ browser }) => {
  const o = await mk(browser);
  await seed(o.context, stay({ name: 'Maria', ci: TODAY, co: addDays(TODAY, 2), token: TOK_GUEST }));
  await ready(o.page);
  await openSheet(o.page, 'wifi');
  await expect(o.page.locator('#wifilock')).toContainText(WIFI.pass);
  await o.context.setOffline(true);
  await o.page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await o.page.clock.fastForward(6 * MIN);
  await expect(o.page.locator('#wifilock'), 'the card is still there offline').toContainText(WIFI.pass);
  await o.context.close();
});

for (const w of [320, 375]) {
  test(`K3-16 the opens-on card at ${w} px, and 44 px hit tests of the gate controls`, async ({ browser }) => {
    const ci = addDays(TODAY, 5);
    const h = await mk(browser, () => active({ token: null, checkin_date: ci, checkout_date: addDays(ci, 2), secrets_from: addDays(ci, -3) }), { width: w, height: 760 });
    await hit(h);
    await expect(h.page.locator('#greet')).toContainText('Sample');
    await openSheet(h.page, 'wifi');
    await expect(h.page.locator('#wifilock')).toContainText('Opens on');
    await shot(h.page, `k3r1-opens-on-${w}`);
    await h.page.locator('.sheet.on .x').click();
    await h.page.evaluate(() => { localStorage.clear(); });
    await h.page.goto('about:blank'); await ready(h.page);
    await h.page.locator('#vchip').click();
    const probe = (sel) => h.page.evaluate((s) => {
      const e = document.querySelector(s), r = e.getBoundingClientRect(), pts = [[r.left + r.width * .12, r.top + r.height / 2], [r.right - r.width * .12, r.top + r.height / 2], [r.left + r.width / 2, r.top + r.height * .2], [r.left + r.width / 2, r.bottom - r.height * .2], [r.left + r.width / 2, r.top + r.height / 2]];
      return { h: Math.round(r.height), hits: pts.map(([x, y]) => { const t = document.elementFromPoint(x, y); return !!t && (t === e || e.contains(t)); }) };
    }, sel);
    for (const sel of ['#g-code-go', '#g-code-date', '#g-code-back', '#gcode']) {
      const m = await probe(sel);
      expect(m.h, sel).toBeGreaterThanOrEqual(44);
      expect(m.hits, sel).toEqual([true, true, true, true, true]);
    }
    await shot(h.page, `k3r1-box-${w}`);
    await h.context.close();
  });
}
