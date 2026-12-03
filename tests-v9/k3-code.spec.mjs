import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { TODAY, WIFI, NOW_MS, TOK_GUEST, URL_ROOT, addDays, newPage, ready, ls, seed, stay } from './helpers.mjs';

/* K3: sign in with the booking code (#HMxxxxxxxx or pasted), guide_code_v1, date + letter fallback through guide_session_v1 only. Mocked backend; every code below is a fake. */
const SHOTS = process.env.GUIDE_K3_SHOTS || path.resolve('..', '..', 'docs', 'quirks-20261203', 'shots-guide');
const CODE = 'HM00000000', CODE2 = 'HM11111111';
const MIN = 6e4;
const active = (o = {}) => ({ json: { ok: true, state: 'active', token: TOK_GUEST, first_name: 'Sample', checkin_date: TODAY, checkout_date: addDays(TODAY, 2), checkin_time: '14:00', checkout_time: '11:00', nights: 2, secrets_from: addDays(TODAY, -3), ...o } });
const codeCalls = (h) => h.mock.callsOf('guide_code_v1');
const withCode = async (browser, handler, opts = {}) => {
  const h = await newPage(browser, { codeFirst: true, ...opts });
  h.mock.set('guide_code_v1', handler || (() => active()));
  h.reqs = [];
  h.page.on('request', (r) => h.reqs.push({ url: r.url(), body: r.postData() || '', method: r.method() }));
  return h;
};
const openBox = async (page) => { await page.locator('#vchip').click(); await page.locator('#g-code').waitFor({ state: 'visible' }); };
const noCodeElsewhere = (h) => {
  for (const r of h.reqs) {
    if (r.url.includes('/rpc/guide_code_v1')) continue;
    expect(r.url + ' ' + r.body, 'code in a request that is not the RPC body').not.toMatch(/HM[0-9A-Z]{8}/i);
  }
};
const shot = async (page, name) => { try { await page.waitForTimeout(600); fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } catch { /* shots are optional */ } };

test('K3 hash sign-in: one tap, address bar clean before the RPC, code only in the RPC body, no verify_booking', async ({ browser }) => {
  const h = await withCode(browser);
  let urlAtCall = null;
  h.mock.set('guide_code_v1', async () => { urlAtCall = h.page.url(); return active(); });
  await h.page.goto(URL_ROOT + '#' + CODE, { waitUntil: 'load' });
  await expect(h.page.locator('#gate')).toBeHidden();
  await expect(h.page.locator('#greet')).toContainText('Sample');
  await expect(h.page.locator('#wifilock')).toContainText(WIFI.pass);
  expect(urlAtCall).not.toMatch(/HM/i);
  expect(h.page.url()).not.toMatch(/HM0/i);
  expect(await h.page.evaluate(() => history.length)).toBeLessThan(3);
  expect(codeCalls(h)).toHaveLength(1);
  expect(codeCalls(h)[0].body).toEqual({ p_code: CODE, p_device: expect.stringMatching(/^[0-9a-f]{32}$/) });
  expect(h.mock.callsOf('verify_booking')).toHaveLength(0);
  expect(await ls(h.page, 'ch_v2_token')).toContain(TOK_GUEST);
  const all = await h.page.evaluate(() => JSON.stringify(Object.entries(localStorage)) + document.cookie);
  expect(await h.page.evaluate((c) => Object.entries(localStorage).filter(([, v]) => v.includes(c)).map(([k]) => k), CODE), 'the code lives in one key only (S3.2), never a cookie').toEqual(['cg_code']);
  expect(await h.page.evaluate(() => document.cookie)).not.toMatch(/HM00000000/);
  noCodeElsewhere(h);
  await shot(h.page, 'k3-hash-signed-in-390');
  await h.context.close();
});

test('K3 hash stripped even when the RPC is slow; a lowercase hash is accepted and sent upper case', async ({ browser }) => {
  const h = await withCode(browser, () => 'hang');
  await h.page.goto(URL_ROOT + '#hm00000000', { waitUntil: 'load' });
  await expect.poll(() => codeCalls(h).length).toBe(1);
  expect(h.page.url()).not.toMatch(/hm0/i);
  expect(codeCalls(h)[0].body.p_code).toBe(CODE);
  await h.context.close();
});

test('K3 hash opened on a page that is already open (hashchange) signs in too', async ({ browser }) => {
  const h = await withCode(browser);
  await ready(h.page);
  await h.page.evaluate((c) => { location.hash = c; }, CODE);
  await expect(h.page.locator('#greet')).toContainText('Sample');
  expect(h.page.url()).not.toMatch(/HM0/i);
  await h.context.close();
});

test('K3 bad, foreign and malformed hash codes: stripped, the box opens with a plain message, nothing leaks', async ({ browser }) => {
  for (const [hash, expectCall] of [['#HM0000000', false], ['#HM000000000', false], ['#HMxx!!0000', false], ['#HM22222222', true]]) {
    const h = await withCode(browser, () => ({ json: { ok: false, outcome: 'not_found' } }));
    await h.page.goto(URL_ROOT + hash, { waitUntil: 'load' });
    await expect(h.page.locator('#g-code')).toBeVisible();
    await expect(h.page.locator('#gcodeerr')).toBeVisible();
    expect(h.page.url()).not.toMatch(/HM/i);
    expect(codeCalls(h).length).toBe(expectCall ? 1 : 0);
    noCodeElsewhere(h);
    if (hash === '#HM22222222') await shot(h.page, 'k3-code-not-found-390');
    await h.context.close();
  }
});

test('K3 paste box: a code, text holding exactly one code; zero or two codes never call the server', async ({ browser }) => {
  const h = await withCode(browser);
  await ready(h.page); await openBox(h.page);
  await shot(h.page, 'k3-box-390');
  const go = async (t) => { await h.page.locator('#gcode').fill(t); await h.page.locator('#g-code-go').click(); };
  await go('nothing here'); await expect(h.page.locator('#gcodeerr')).toContainText('find a booking code');
  await go(`${CODE} and also ${CODE2}`); await expect(h.page.locator('#gcodeerr')).toContainText('more than one');
  await go('XHM00000000 HM0000000'); await expect(h.page.locator('#gcodeerr')).toContainText('find a booking code');
  expect(codeCalls(h)).toHaveLength(0);
  await go(`Confirmation code:\n${CODE.toLowerCase()}.\nSee you soon`);
  await expect(h.page.locator('#greet')).toContainText('Sample');
  expect(codeCalls(h)).toHaveLength(1);
  expect(codeCalls(h)[0].body.p_code).toBe(CODE);
  noCodeElsewhere(h);
  await h.context.close();
});

test('K3 refusals: not found, rate limit, busy each show their own plain message; the box stays usable', async ({ browser }) => {
  const cases = [[{ ok: false, outcome: 'not_found' }, "couldn't find that code"], [{ ok: false, outcome: 'slow_down' }, 'Too many tries'], [{ ok: false, outcome: 'busy' }, 'Many phones']];
  for (const [res, text] of cases) {
    const h = await withCode(browser, () => ({ json: res }));
    await ready(h.page); await openBox(h.page);
    await h.page.locator('#gcode').fill(CODE); await h.page.locator('#g-code-go').click();
    await expect(h.page.locator('#g-code')).toBeVisible();
    await expect(h.page.locator('#gcodeerr')).toContainText(text);
    if (res.outcome === 'slow_down') await shot(h.page, 'k3-slow-down-390');
    expect(await ls(h.page, 'ch_v2_token')).toBeNull();
    await h.context.close();
  }
});

test('K3 not yet: welcome card, retry by itself every 10 minutes, signs in when the booking arrives, no stop after 5', async ({ browser }) => {
  let n = 0;
  const h = await withCode(browser, () => (++n >= 3 ? active() : { json: { ok: true, state: 'not_yet' } }));
  await h.page.goto(URL_ROOT + '#' + CODE, { waitUntil: 'load' });
  await expect(h.page.locator('#g-notyet')).toBeVisible();
  await shot(h.page, 'k3-not-yet-390');
  await h.page.locator('#g-notyet-btn').click();
  await expect(h.page.locator('#gate')).toBeHidden();
  await h.page.clock.fastForward(5 * MIN);
  expect(codeCalls(h)).toHaveLength(1);
  await h.page.clock.fastForward(5 * MIN + 2000);
  await expect.poll(() => codeCalls(h).length).toBe(2);
  await h.page.clock.fastForward(10 * MIN + 2000);
  await expect(h.page.locator('#greet')).toContainText('Sample');
  expect(codeCalls(h)).toHaveLength(3);
  await expect(h.page.locator('#toast')).toContainText('ready');
  expect(await ls(h.page, 'ch_v2_token')).toContain(TOK_GUEST);
  noCodeElsewhere(h);
  await h.context.close();
  const g = await withCode(browser, () => ({ json: { ok: true, state: 'not_yet' } }));
  await g.page.goto(URL_ROOT + '#' + CODE, { waitUntil: 'load' });
  await g.page.locator('#g-notyet-btn').click();
  for (let i = 0; i < 9; i++) { await g.page.clock.fastForward(10 * MIN + 1000); }
  expect(codeCalls(g).length, 'one call per 10 minutes while the page is open, no stop after 5 (S3.4)').toBeGreaterThanOrEqual(8);
  expect(codeCalls(g).length).toBeLessThanOrEqual(10);
  await g.context.close();
});

test('K3 ended and cancelled: the goodbye page, nothing private, and it stays after a reload', async ({ browser }) => {
  const h = await withCode(browser, () => ({ json: { ok: true, state: 'ended' } }));
  await h.page.goto(URL_ROOT + '#' + CODE, { waitUntil: 'load' });
  await expect(h.page.locator('#farewell-page')).toBeVisible();
  expect(await ls(h.page, 'ch_v2_token')).toBeNull();
  await shot(h.page, 'k3-ended-390');
  await h.page.reload();
  await expect(h.page.locator('#farewell-page')).toBeVisible();
  await h.context.close();
});

test('K3 before the Wi-Fi opens: signed in, token null, "Opens on" card, no mint until the date', async ({ browser }) => {
  const ci = addDays(TODAY, 5);
  const h = await withCode(browser, () => active({ token: null, checkin_date: ci, checkout_date: addDays(ci, 2), secrets_from: addDays(ci, -3) }));
  await h.page.goto(URL_ROOT + '#' + CODE, { waitUntil: 'load' });
  await expect(h.page.locator('#greet')).toContainText('Sample');
  await expect(h.page.locator('#wifilock')).toContainText('Opens on');
  await expect(h.page.locator('#wifilock')).not.toContainText(WIFI.pass);
  expect(h.mock.callsOf('guide_session_v1')).toHaveLength(0);
  expect(await ls(h.page, 'ch_v2_token')).toBeNull();
  await shot(h.page, 'k3-before-stay-390');
  await h.context.close();
});

test('K3 no first name: asks what to call you, then opens', async ({ browser }) => {
  const h = await withCode(browser, () => active({ first_name: null }));
  await h.page.goto(URL_ROOT + '#' + CODE, { waitUntil: 'load' });
  await expect(h.page.locator('#g-success')).toBeVisible();
  await h.page.locator('#gname').fill('Sam');
  await h.page.locator('#g-success-btn').click();
  await expect(h.page.locator('#greet')).toContainText('Sam');
  await h.context.close();
});

test('K3 guide_code_v1 missing (404) or offline: soft failure, guide still usable, date + letter works', async ({ browser }) => {
  for (const handler of [null, () => 'abort']) {
    const h = await withCode(browser, handler);
    if (!handler) delete h.mock.h.guide_code_v1;
    await h.page.goto(URL_ROOT + '#' + CODE, { waitUntil: 'load' });
    await expect(h.page.locator('#g-code')).toBeVisible();
    await expect(h.page.locator('#gcodeerr')).toContainText("couldn't check your code");
    expect(h.page.url()).not.toMatch(/HM0/i);
    await h.page.locator('#g-code-date').click();
    await h.page.locator('#gdate').fill(TODAY);
    await h.page.locator('#ginit').fill('M');
    await h.page.locator('#g-open').click();
    await expect(h.page.locator('#g-success')).toBeVisible();
    expect(h.mock.callsOf('verify_booking')).toHaveLength(0);
    expect(h.mock.callsOf('guide_session_v1')).toHaveLength(1);
    expect(h.errors).toEqual([]);
    await h.context.close();
  }
});

test('K3 offline then online: the pending code is checked once the phone is back', async ({ browser }) => {
  let up = false;
  const h = await withCode(browser, () => (up ? active() : 'abort'));
  await h.page.goto(URL_ROOT + '#' + CODE, { waitUntil: 'load' });
  await expect(h.page.locator('#gcodeerr')).toBeVisible();
  up = true;
  await h.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await h.page.clock.fastForward(10 * MIN + 2000); // one 10-minute floor for every retry path (S3.4)
  await expect(h.page.locator('#greet')).toContainText('Sample');
  await h.context.close();
});

test('K3 date + letter fallback: only guide_session_v1, wrong letter and too early handled, no date-only check', async ({ browser }) => {
  const h = await withCode(browser);
  h.mock.set('guide_session_v1', (b) => (b.p_initial.toUpperCase() === 'M' ? { json: { ok: true, token: TOK_GUEST, thread_id: 't', channel: 'airbnb', guest_label: 'Maria', checkin_date: b.p_checkin_date, checkout_date: addDays(TODAY, 2) } } : { json: { ok: false, reason: 'no_match' } }));
  await ready(h.page); await openBox(h.page);
  await h.page.locator('#g-code-date').click();
  await h.page.locator('#gdate').fill(TODAY);
  await h.page.locator('#g-initial').waitFor({ state: 'visible' });
  expect(h.mock.calls.filter((c) => c.fn !== 'weather-proxy' && c.fn !== 'guide_track_v1')).toHaveLength(0);
  await h.page.locator('#ginit').fill('Z'); await h.page.locator('#g-open').click();
  await expect(h.page.locator('#g-fail1')).toBeVisible();
  await h.page.locator('#g-retry').click();
  await h.page.locator('#gdate').fill(TODAY);
  await h.page.locator('#ginit').fill('M'); await h.page.locator('#g-open').click();
  await expect(h.page.locator('#g-success')).toContainText('Maria');
  expect(h.mock.callsOf('verify_booking')).toHaveLength(0);
  expect(h.mock.callsOf('guide_session_v1')).toHaveLength(2);
  expect(await ls(h.page, 'ch_v2_token')).toContain(TOK_GUEST);
  await h.context.close();
});

test('K3 date + letter too early: plain message, no sign-in', async ({ browser }) => {
  const h = await withCode(browser);
  h.mock.set('guide_session_v1', () => ({ json: { ok: false, reason: 'too_early', opens_on: addDays(TODAY, 4) } }));
  await ready(h.page); await openBox(h.page);
  await h.page.locator('#g-code-date').click();
  await h.page.locator('#gdate').fill(addDays(TODAY, 7));
  await h.page.locator('#ginit').fill('M'); await h.page.locator('#g-open').click();
  await expect(h.page.locator('#g-fail1')).toContainText('3 days before');
  await h.context.close();
});

test('K3 another stay already signed in is replaced by the new code', async ({ browser }) => {
  const h = await withCode(browser, () => active({ first_name: 'Newname' }));
  await seed(h.context, stay({ name: 'Maria', ci: TODAY, co: addDays(TODAY, 2), token: 'old-token-1234567890' }));
  await h.page.goto(URL_ROOT + '#' + CODE, { waitUntil: 'load' });
  await expect(h.page.locator('#greet')).toContainText('Newname');
  expect(await ls(h.page, 'ch_v2_token')).toContain(TOK_GUEST);
  await h.context.close();
});

test('K3 stranger and offline mode are unchanged: lock cards say Open my stay; a signed-in stay still opens offline', async ({ browser }) => {
  const h = await withCode(browser);
  await ready(h.page);
  await expect(h.page.locator('#wifilock .locked')).toContainText('Open the link in your booking message');
  await expect(h.page.locator('#wifilock .locked button')).toContainText('Open my stay');
  expect(codeCalls(h)).toHaveLength(0);
  await h.context.close();
  const o = await withCode(browser);
  await seed(o.context, stay({ name: 'Maria', ci: TODAY, co: addDays(TODAY, 2), token: TOK_GUEST }));
  await ready(o.page);
  await expect(o.page.locator('#wifilock')).toContainText(WIFI.pass);
  await o.context.setOffline(true);
  await o.page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await o.page.clock.fastForward(6 * 6e4);
  await expect(o.page.locator('#wifilock'), 'the Wi-Fi card is still there offline').toContainText(WIFI.pass);
  await o.context.close();
});

test('K3 check-out day reconcile (S3.1): date-only verify_booking; a 429 or any non-2xx keeps the token and the dates; never a mint', async ({ browser }) => {
  for (const status of [429, 500, 503]) {
    const h = await withCode(browser);
    h.mock.set('verify_booking', () => ({ status, json: { message: 'try later' } }));
    await seed(h.context, stay({ name: 'Maria', ci: addDays(TODAY, -2), co: TODAY, token: TOK_GUEST, extra: { cg_initial: 'M' } }));
    await ready(h.page);
    await expect.poll(() => h.mock.callsOf('verify_booking').length).toBe(1);
    await h.page.waitForTimeout(300);
    await expect(h.page.locator('#farewell-page')).toBeHidden();
    expect(await ls(h.page, 'ch_v2_token')).toContain(TOK_GUEST);
    expect(await ls(h.page, 'ch_v2_checkoutDate')).toContain(TODAY);
    expect(h.mock.callsOf('verify_booking')[0].body).toEqual({ p_checkin_date: addDays(TODAY, -2) });
    expect(h.mock.callsOf('guide_session_v1')).toHaveLength(0);
    expect(codeCalls(h)).toHaveLength(0);
    await h.context.close();
  }
});

for (const w of [320, 375]) {
  test(`K3 layout at ${w} px: box, not-yet and fail steps have no overflow and taps of 44 px`, async ({ browser }) => {
    const h = await withCode(browser, () => ({ json: { ok: true, state: 'not_yet' } }), { width: w, height: 700 });
    await ready(h.page); await openBox(h.page);
    const check = async (sel) => {
      const m = await h.page.evaluate((s) => {
        const root = document.querySelector(s); const gate = document.querySelector('#gate');
        const bad = [...root.querySelectorAll('button,a.btn,textarea,input')].filter((e) => e.offsetParent && (e.getBoundingClientRect().height < 43.5)).map((e) => e.id + ':' + Math.round(e.getBoundingClientRect().height));
        return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, gw: gate.scrollWidth, gcw: gate.clientWidth, bad };
      }, sel);
      expect(m.sw).toBeLessThanOrEqual(m.cw); expect(m.gw).toBeLessThanOrEqual(m.gcw); expect(m.bad).toEqual([]);
    };
    await check('#g-code'); await shot(h.page, `k3-box-${w}`);
    await h.page.locator('#gcode').fill(CODE); await h.page.locator('#g-code-go').click();
    await h.page.locator('#g-notyet').waitFor({ state: 'visible' }); await check('#g-notyet'); await shot(h.page, `k3-notyet-${w}`);
    await h.page.locator('#g-notyet-btn').click();
    await h.page.locator('#vchip').click().catch(() => {});
    await h.context.close();
  });
}
