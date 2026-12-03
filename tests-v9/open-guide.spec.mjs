import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { NOW_MS, TODAY, WIFI, TOK_GUEST, TOK_NAME, PASS, URL_ROOT, PORT, newPage, ready, seed, stay, ls, guestGate, addDays } from './helpers.mjs';

/* quirks-20261203 lane L3: the guide opens for everyone; only private items ask for the booking; events go to guide_track_v1.
   Every Supabase call is answered by the mock in helpers.mjs (nothing leaves this machine). Invented values only. */
const clean = async (h) => { await h.context.close(); };
const SHOTS = process.env.GUIDE_SHOTS_DIR || 'out/shots';
const shot = async (page, name) => { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name), animations: 'disabled' }); };
const SW_URL = `http://127.0.0.1:${PORT}/Welcome-To-Cascades-/index.html?sw=1`;
const ON_GROUND = '+639170000000';
/* D-471: the name page is the first screen, so a phone that browses with no stay and no gate is a phone on a 24 h guest pass. The events, the layout and the lock cards of an unsigned visitor are tested on that phone. */
const PASS_PHONE = { cg_guest_until: String(NOW_MS + 3600e3), cg_guest_name: 'Pia' };

/** Inject the test-only overrides so the positive path of the events can run on 127.0.0.1 in an automated browser. */
async function allowEvents(context, { host = true, webdriver = true } = {}) {
  await context.addInitScript((o) => { window.__cgTrk = o; }, { host, webdriver });
}
/** Answer guide_track_v1 and keep every batch. */
function recordBatches(mock) {
  const batches = [];
  mock.set('guide_track_v1', (b) => { batches.push(b); return { json: { ok: true, stored: (b.p_events || []).length } }; });
  return batches;
}
/** Hand-written mirror of the checks in guide_track_v1 (migration 20261206000000, section 6) and the guide_events table. */
const META_KEYS = ['k', 'src', 'kind', 'lang', 'tab', 'theme', 'dir', 'n', 'from', 'to', 'result', 'method', 'status', 'count', 'len', 'ok'];
function problems(batch) {
  const out = [];
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(batch.p_device || '')) out.push('device ' + batch.p_device);
  if (!Array.isArray(batch.p_events) || batch.p_events.length < 1 || batch.p_events.length > 20) out.push('events size ' + (batch.p_events || []).length);
  if (batch.p_version != null && !/^[0-9.]{1,12}$/.test(batch.p_version)) out.push('version ' + batch.p_version);
  for (const e of batch.p_events || []) {
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(e.name || '')) out.push('name ' + e.name);
    if (e.section != null && !/^[a-z0-9_-]{1,40}$/.test(e.section)) out.push('section ' + e.section);
    if (e.target != null && !/^[A-Za-z0-9_:.-]{1,80}$/.test(e.target)) out.push('target ' + e.target);
    if (e.value != null && !(typeof e.value === 'number' && Math.abs(e.value) <= 1e9 && e.value === Math.round(e.value * 1000) / 1000)) out.push('value ' + e.value);
    if (!(e.at && Number.isFinite(Date.parse(e.at)))) out.push('at ' + e.at);
    if (e.meta != null) {
      if (typeof e.meta !== 'object' || Array.isArray(e.meta)) out.push('meta shape');
      else {
        for (const [k, v] of Object.entries(e.meta)) {
          if (!META_KEYS.includes(k)) out.push('meta key ' + k);
          if (!(typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && /^[A-Za-z0-9_:.-]{1,40}$/.test(v)))) out.push('meta value ' + k + '=' + v);
        }
        if (JSON.stringify(e.meta).length > 190) out.push('meta size');
      }
    }
    for (const k of Object.keys(e)) if (!['name', 'at', 'section', 'target', 'value', 'meta'].includes(k)) out.push('extra field ' + k);
  }
  return out;
}
const allEvents = (batches) => batches.flatMap((b) => b.p_events);
/** Make the page "hidden" (what leaving the tab does) so the queue is flushed, then bring it back. */
async function hideAndShow(page) {
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
}
const openSheet = async (page, n) => { await page.evaluate((k) => document.querySelector(`[data-open="${k}"]`).click(), n); await expect(page.locator(`#sh-${n}.on`)).toHaveCount(1); };

// public emergency lines (hospital patient care, police, fire): published for everyone, not an on-ground contact
const PUBLIC_LINES = /\+63 ?962 ?316 ?0213|\+63 ?998 ?598 ?7207|\+63 ?943 ?341 ?5561|0943 341 5561/g;
// the on-ground person's name and any mobile number that is not a public line (generic: no real value is kept in this file)
const NO_ONGROUND = /Demo host|\+63 ?9\d\d|09\d{2} ?\d{3} ?\d{4}|9\d{2} ?\d{3} ?\d{4}/;

/* ---------- 1. first open: no gate ---------- */
test('OG1 a first-time visitor meets the name page: the gate is up, the guide behind it is inert, no sign-in call (D-471 replaces "the guide opens at once")', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await ready(h.page);
  await expect(h.page.locator('#gate')).toBeVisible();
  await expect(h.page.locator('#gn')).toBeVisible();
  expect(await h.page.evaluate(() => document.querySelector('#book').inert && document.querySelector('.dock').inert), 'the guide behind the name page is inert').toBe(true);
  await h.page.waitForTimeout(500);
  expect(h.mock.callsOf('verify_booking'), 'no check at open').toEqual([]);
  expect(h.mock.callsOf('guide_session_v1'), 'no sign-in at open').toEqual([]);
  expect(h.mock.callsOf('guide_name_v1'), 'no name call before a name is sent').toEqual([]);
  expect(h.mock.callsOf('guide_secrets_v1'), 'no secrets at open').toEqual([]);
  expect(h.errors).toEqual([]);
  expect(h.consoleErrors).toEqual([]);
  await shot(h.page, 'open-first-375.png');
  await clean(h);
});

test('OG1b the chip is for unverified visitors only: a signed-in stay and staff do not get it', async ({ browser }) => {
  for (const entries of [stay({ ci: TODAY, co: addDays(TODAY, 2), token: TOK_GUEST }), { ch_v2_isAdmin: 'true', ch_v2_verified: 'true', ch_v2_guestName: JSON.stringify('Staff') }]) {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, entries);
    await ready(h.page);
    await expect(h.page.locator('#gate')).toBeHidden();
    await expect(h.page.locator('#vchip')).toBeHidden();
    await clean(h);
  }
});

/* ---------- 2. every private item is locked ---------- */
test('OG2 every private item is locked before sign-in: Wi-Fi, door guide, name and dates, on-ground contact', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await ready(h.page);
  await openSheet(h.page, 'wifi');
  await expect(h.page.locator('#wifilock .locked')).toHaveCount(1);
  await expect(h.page.locator('#wifilock .locked')).toContainText('Open the link in your booking message');
  await expect(h.page.locator('#wifilock .qrbox')).toHaveCount(0);
  await expect(h.page.locator('#sh-wifi')).not.toContainText(WIFI.pass);
  await h.page.evaluate(() => document.querySelector('.sheet.on [data-close]').click());
  await openSheet(h.page, 'arrive');
  await expect(h.page.locator('#locklock .locked')).toHaveCount(1);
  await expect(h.page.locator('#locklock img')).toHaveCount(0);
  await h.page.evaluate(() => document.querySelector('.sheet.on [data-close]').click());
  // stay facts are the house defaults, never a person's
  await expect(h.page.locator('#tin')).toHaveText('2:00 PM');
  await expect(h.page.locator('#tout')).toHaveText('12:00 noon');
  await expect(h.page.locator('#stay-sub')).toBeHidden();
  expect(await h.page.evaluate(() => [...document.querySelectorAll('#stayline span:not(.wxpill)')].map((x) => x.textContent))).toEqual(['Check-in 2:00 PM', 'Check-out 12:00 noon']);
  // the on-ground person: only "Message your host", no call tile, no number anywhere in the live DOM
  // (the tile sits in another chapter of the pager, so check the hidden property, not on-screen visibility)
  const og = await h.page.evaluate(() => ({
    not: [...document.querySelectorAll('.calls [data-og-not]')].map((e) => [e.hidden, e.textContent]),
    has: [...document.querySelectorAll('.calls [data-og-has]')].map((e) => e.hidden),
  }));
  expect(og.not.length).toBeGreaterThan(0);
  expect(og.not.every(([hid]) => hid === false)).toBe(true);
  expect(og.not.map((x) => x[1]).join(' ')).toContain('Message your host');
  expect(og.has.every((v) => v === true)).toBe(true);
  const dom = await h.page.evaluate(() => ({ html: document.documentElement.outerHTML, tel: [...document.querySelectorAll('a[href^="tel:"]')].map((a) => a.getAttribute('href')) }));
  expect(dom.html.replace(PUBLIC_LINES, '')).not.toMatch(NO_ONGROUND);
  expect([...new Set(dom.tel)].sort(), 'only the public emergency and hospital lines').toEqual(['tel:160', 'tel:+63835523162', 'tel:+639433415561', 'tel:+639623160213', 'tel:+639985987207', 'tel:911'].sort());
  expect(h.mock.callsOf('guide_secrets_v1')).toEqual([]);
  await clean(h);
});

/* ---------- 3. no phone or on-ground name in the source ---------- */
test('OG3 no on-ground phone or name in index.html or sw.js (source, not only DOM)', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  for (const f of ['index.html', 'sw.js']) {
    const body = await (await h.page.request.get(`http://127.0.0.1:${PORT}/${f}`)).text();
    expect(body, f).not.toMatch(/Demo host/);
    expect(body.replace(PUBLIC_LINES, ''), f).not.toMatch(NO_ONGROUND);
    // the hospital patient-care line is a public number and allowed; any other mobile number is not
    expect(body.replace(PUBLIC_LINES, ''), f).not.toMatch(/\+639\d{9}|\b09\d{9}\b|\+63 ?9\d\d/);
    if (f === 'index.html') {
      const tels = [...body.matchAll(/tel:([^"'`\s>]+)/g)].map((m) => m[1]).filter((v) => /^\+?\d+$/.test(v));
      expect([...new Set(tels)].sort(), 'tel: links in the source').toEqual(['+63835523162', '+639433415561', '+639623160213', '+639985987207', '160', '911'].sort());
      expect(body).toContain('cascadereservations@gmail.com'.slice(0, 0) + 'cascadereservations@gmail.com'); // the public address is untouched
    }
  }
  await clean(h);
});

/* ---------- 4. keep browsing ---------- */
/* OG4 and OG4b (Keep browsing on the gate) retired in D-471: the name page has no Keep browsing. Equivalent protection: name-gate.spec NG1 asserts #g-guide-back does not exist and #book is inert; k3r1 K3-6 (return to the sheet after a lock card) covers the return path. */


/* ---------- 5. verify from a lock, and land back on the item ---------- */
for (const [sheet, lock] of [['wifi', '#wifilock'], ['arrive', '#locklock']]) {
  test(`OG5 verify from the ${sheet} lock card returns to the ${sheet} sheet with the item unlocked`, async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, PASS_PHONE); // lock cards are shown only to a phone on a 24 h pass (the code way is in k3r1.spec.mjs K3-6)
    await ready(h.page);
    await openSheet(h.page, sheet);
    await h.page.locator(`${lock} .locked [data-open="verify"]`).click();
    await expect(h.page.locator('#g-name')).toBeVisible();
    await guestGate(h.page);
    await expect(h.page.locator('#gate')).toBeHidden();
    await expect(h.page.locator(`#sh-${sheet}.on`), 'back on the item').toHaveCount(1);
    if (sheet === 'wifi') await expect(h.page.locator('#wifilock')).toContainText(WIFI.pass);
    else { await expect(h.page.locator('#locklock .locked')).toHaveCount(0); await expect(h.page.locator('#locklock img')).toHaveCount(1); }
    await expect(h.page.locator('#vchip')).toBeHidden();
    await clean(h);
  });
}

test('OG5b verify from the welcome chip lands on the welcome chapter, the contact chapter now shows the on-ground number, and a wrong date does not unlock anything', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await ready(h.page);
  expect(await ls(h.page, 'ch_v2_verified')).toBeNull();
  await guestGate(h.page);
  await expect(h.page.locator('#gate')).toBeHidden();
  await expect(h.page.locator('.sheet.on')).toHaveCount(0);
  await expect.poll(() => h.page.evaluate(() => [...document.querySelectorAll('.dot')].findIndex((d) => d.getAttribute('aria-current') === 'true'))).toBe(0);
  await openSheet(h.page, 'concierge'); // the contact tile sits in the concierge sheet, so it can only be on screen once the sheet is open
  await expect(h.page.locator('.calls [data-og-has]')).toBeVisible({ timeout: 8000 });
  await expect.poll(() => h.page.evaluate(() => document.querySelector('.calls [data-og-tel]').getAttribute('href'))).toBe('tel:' + ON_GROUND);
  await expect(h.page.locator('.calls [data-og-not]')).toBeHidden();
  await clean(h);
});

/* ---------- 6. farewell, expiry, staff unchanged ---------- */
test('OG6 an expired stay still shows the farewell, a staff device is not gated, and sign-out of a guest returns to the name page', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await seed(h.context, stay({ ci: addDays(TODAY, -9), co: addDays(TODAY, -6), token: TOK_GUEST }));
  await ready(h.page);
  await expect(h.page.locator('#farewell-page')).toBeVisible();
  await expect(h.page.locator('#vchip')).toBeHidden();
  await clean(h);
  const g = await newPage(browser, { gate: false });
  await seed(g.context, stay({ ci: TODAY, co: addDays(TODAY, 2), token: TOK_GUEST }));
  await ready(g.page);
  await expect(g.page.locator('#wifilock')).toContainText(WIFI.pass);
  await g.page.evaluate(() => document.querySelector('#signout').click());
  await expect(g.page.locator('#g-name')).toBeVisible(); // D-471: sign-out returns to the name page
  await expect(g.page.locator('#wifilock .locked')).toHaveCount(1);
  await clean(g);
});

/* ---------- 7. nearby, dining, deep link, install prompt, offline start without a gate ---------- */
test('OG7 Nearby and dining open from the first screen, a chapter deep link works, an install prompt event is harmless', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await seed(h.context, PASS_PHONE);
  await h.page.goto(URL_ROOT + '#city', { waitUntil: 'load' });
  await expect(h.page.locator('#gate')).toBeHidden();
  await expect.poll(() => h.page.evaluate(() => [...document.querySelectorAll('.dot')].findIndex((d) => d.getAttribute('aria-current') === 'true'))).toBe(2);
  await h.page.evaluate(() => document.querySelector('#dots .dot[data-ch="0"]').click());
  await openSheet(h.page, 'nearby');
  await h.page.evaluate(() => document.querySelector('.sheet.on [data-close]').click());
  await openSheet(h.page, 'dmap');
  await expect(h.page.locator('#sh-dmap iframe')).toHaveCount(1);
  await h.page.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = () => {}; window.dispatchEvent(e); });
  expect(h.errors).toEqual([]);
  expect(h.consoleErrors).toEqual([]);
  await clean(h);
});

test('OG7b offline start: the service worker serves the name page to a first-time visitor', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await h.page.goto(SW_URL, { waitUntil: 'load' });
  await expect.poll(() => h.page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return !!(r && r.active && r.active.state === 'activated'); }), { timeout: 20000 }).toBe(true);
  await h.page.reload({ waitUntil: 'load' });
  await expect.poll(() => h.page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 20000 }).toBe(true);
  await h.page.waitForTimeout(500);
  await h.context.setOffline(true);
  await h.page.reload({ waitUntil: 'load' });
  await expect(h.page.locator('#gate')).toBeVisible();
  await expect(h.page.locator('#gn')).toBeVisible();
  await expect(h.page.locator('#wifilock .locked')).toHaveCount(1);
  await clean(h);
});

/* ---------- 8. events ---------- */
test('OG8 nothing is sent before first paint or in the first seconds; then one valid batch on hide, with no token before sign-in', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await seed(h.context, PASS_PHONE);
  await allowEvents(h.context);
  const batches = recordBatches(h.mock);
  await ready(h.page);
  await h.page.waitForTimeout(1500);
  expect(h.mock.callsOf('guide_track_v1'), 'no network for events while the page is new').toEqual([]);
  await hideAndShow(h.page);
  await expect.poll(() => batches.length).toBeGreaterThanOrEqual(1);
  expect(batches.flatMap(problems)).toEqual([]);
  const names = allEvents(batches).map((e) => e.name);
  expect(names).toContain('guide_open');
  expect(names).toContain('browse_guest');
  expect(names).toContain('section_view');
  expect(batches.every((b) => b.p_token == null), 'unverified: no token').toBe(true);
  const open = allEvents(batches).find((e) => e.name === 'guide_open');
  expect(open.meta).toEqual({ src: 'link', kind: 'web', theme: expect.stringMatching(/^(light|dark)$/) });
  expect(allEvents(batches).find((e) => e.name === 'section_view').section).toBe('welcome');
  expect(h.errors).toEqual([]);
  await clean(h);
});

test('OG8b ?s=qr gives src qr', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await allowEvents(h.context);
  const batches = recordBatches(h.mock);
  await h.page.goto(URL_ROOT + '?s=qr', { waitUntil: 'load' });
  await hideAndShow(h.page);
  await expect.poll(() => batches.length).toBeGreaterThanOrEqual(1);
  expect(allEvents(batches).find((e) => e.name === 'guide_open').meta.src).toBe('qr');
  await clean(h);
});

test('OG8c the 30 second tick sends one batch of at most 20; taps, chapters, copy, calls and links carry the agreed names and targets', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await seed(h.context, PASS_PHONE);
  await allowEvents(h.context);
  const batches = recordBatches(h.mock);
  await ready(h.page);
  await h.page.evaluate(() => { document.querySelector('#dots .dot[data-ch="1"]').click(); });
  await expect.poll(() => h.page.evaluate(() => document.querySelectorAll('.dot')[1].getAttribute('aria-current'))).toBe('true');
  await openSheet(h.page, 'wifi');
  await h.page.evaluate(() => document.querySelector('#sh-wifi [data-copy]').click());
  await h.page.evaluate(() => document.querySelector('.sheet.on [data-close]').click());
  await openSheet(h.page, 'dmap');
  await h.page.evaluate(() => document.querySelector('.sheet.on [data-close]').click());
  await h.page.evaluate(() => { const a = document.querySelector('a[href="tel:911"]'); a.addEventListener('click', (e) => e.preventDefault()); a.click(); const l = document.querySelector('a[href^="https://www.airbnb.com"]'); l.addEventListener('click', (e) => e.preventDefault()); l.click(); });
  await h.page.clock.fastForward(31000);
  await expect.poll(() => batches.length).toBeGreaterThanOrEqual(1);
  expect(batches.flatMap(problems)).toEqual([]);
  expect(batches[0].p_events.length).toBeLessThanOrEqual(20);
  const ev = allEvents(batches);
  const has = (name, target) => ev.some((e) => e.name === name && (target === undefined || e.target === target));
  expect(has('section_view')).toBe(true);
  expect(ev.filter((e) => e.name === 'section_view').map((e) => e.section)).toContain('house');
  expect(has('sheet_open', 'wifi')).toBe(true);
  expect(has('copy', 'copy_other'), 'the public network name is copy_other').toBe(true);
  expect(has('copy', 'wifi_copy'), 'not the password: no sign-in here').toBe(false);
  expect(has('map_open', 'dining_map')).toBe(true);
  expect(has('call', 'call_911')).toBe(true);
  expect(has('link_out', 'airbnb')).toBe(true);
  await clean(h);
});

test('OG8c2 only the password copy of a signed-in guest is wifi_copy', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await allowEvents(h.context);
  await seed(h.context, stay({ ci: TODAY, co: addDays(TODAY, 2), token: TOK_GUEST }));
  const batches = recordBatches(h.mock);
  await ready(h.page);
  await openSheet(h.page, 'wifi');
  await expect(h.page.locator('#wifilock')).toContainText(WIFI.pass);
  await h.page.evaluate(() => { document.querySelector('#wifinet [data-copy]').click(); document.querySelector('#wifilock [data-copy]').click(); });
  await hideAndShow(h.page);
  await expect.poll(() => allEvents(batches).filter((e) => e.name === 'copy').length).toBe(2);
  expect(allEvents(batches).filter((e) => e.name === 'copy').map((e) => e.target).sort()).toEqual(['copy_other', 'wifi_copy']);
  await clean(h);
});

test('OG8d name sign-in events: guide_open and verify_start before sign-in carry no token, verify_ok carries it, no name or date in any payload (was: date + letter fail and ok events, removed in D-471)', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await allowEvents(h.context);
  const batches = recordBatches(h.mock);
  await ready(h.page);
  await guestGate(h.page);
  await expect(h.page.locator('#gate')).toBeHidden();
  await hideAndShow(h.page);
  await expect.poll(() => allEvents(batches).some((e) => e.name === 'verify_ok')).toBe(true);
  expect(batches.flatMap(problems)).toEqual([]);
  const ev = allEvents(batches);
  const of = (n) => ev.filter((e) => e.name === n);
  expect(of('verify_start')).toHaveLength(1);
  expect(of('verify_start')[0].meta).toEqual({ from: 'gate' });
  expect(of('verify_fail')).toHaveLength(0);
  expect(of('verify_ok')).toHaveLength(1);
  const tokenBatches = batches.filter((b) => b.p_token);
  expect(tokenBatches.every((b) => b.p_token === TOK_NAME)).toBe(true);
  expect(tokenBatches.flatMap((b) => b.p_events.map((e) => e.name))).toEqual(expect.arrayContaining(['verify_ok']));
  expect(batches.filter((b) => !b.p_token).flatMap((b) => b.p_events.map((e) => e.name))).toEqual(expect.arrayContaining(['guide_open', 'verify_start']));
  const wire = JSON.stringify(batches.map((b) => ({ ...b, p_events: b.p_events.map(({ at, ...e }) => e) }))); // "at" is the send time, not a stay date
  expect(wire, 'no stay date, name or pass on the wire').not.toMatch(new RegExp(`${TODAY}|Maria|Santos|${PASS}`));
  await clean(h);
});

test('OG8d2 sign in, then hide: one token group per request, never two requests at once, nothing lost', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await allowEvents(h.context);
  const batches = []; let live = 0, peak = 0;
  h.mock.set('guide_track_v1', async (b) => { live++; peak = Math.max(peak, live); batches.push(b); await new Promise((r) => setTimeout(r, 400)); live--; return { json: { ok: true, stored: (b.p_events || []).length } }; });
  await ready(h.page);
  await guestGate(h.page);
  await expect(h.page.locator('#gate')).toBeHidden();
  await hideAndShow(h.page); // tokenless events (open, start) and the verify_ok that carries the token are both queued
  await expect.poll(() => allEvents(batches).some((e) => e.name === 'verify_ok'), { timeout: 8000 }).toBe(true);
  await expect.poll(() => live).toBe(0);
  expect(batches.length, 'the two token groups went out as two requests').toBeGreaterThanOrEqual(2);
  expect(peak, 'never two requests in flight at once').toBe(1);
  expect(batches.every((b) => new Set(b.p_events.map((e) => e.name)).size > 0 && (b.p_token === null || b.p_token === TOK_NAME))).toBe(true);
  expect(batches.filter((b) => b.p_token).flatMap((b) => b.p_events.map((e) => e.name))).toContain('verify_ok');
  expect(batches.filter((b) => !b.p_token).flatMap((b) => b.p_events.map((e) => e.name))).toEqual(expect.arrayContaining(['guide_open', 'verify_start']));
  await clean(h);
});

test('OG8d3 a send that is never answered does not block the next one, and its batch is not sent twice', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await allowEvents(h.context);
  const batches = []; let n = 0;
  h.mock.set('guide_track_v1', async (b) => { batches.push(b); if (++n === 1) await new Promise((r) => setTimeout(r, 60000)); return { json: { ok: true, stored: (b.p_events || []).length } }; });
  await ready(h.page);
  await hideAndShow(h.page); // first batch: never answered
  await expect.poll(() => batches.length).toBe(1);
  await guestGate(h.page);
  await expect(h.page.locator('#gate')).toBeHidden();
  await hideAndShow(h.page);
  expect(batches.length, 'still waiting on the first').toBe(1);
  await h.page.clock.runFor(11000).catch(() => {});
  await expect.poll(() => allEvents(batches).some((e) => e.name === 'verify_ok'), { timeout: 20000 }).toBe(true);
  expect(allEvents(batches).filter((e) => e.name === 'guide_open').length).toBe(1);
});

test('OG8e lock card tap names its target and marks the verify start as from lock', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await seed(h.context, PASS_PHONE);
  await allowEvents(h.context);
  const batches = recordBatches(h.mock);
  await ready(h.page);
  await openSheet(h.page, 'wifi');
  await h.page.locator('#wifilock .locked [data-open="verify"]').click();
  await h.page.locator('#g-name').waitFor({ state: 'visible' });
  await h.page.locator('#gn').fill('Maria'); await h.page.locator('#g-name-go').click(); // the verify start is recorded when the name is sent
  await hideAndShow(h.page);
  await expect.poll(() => allEvents(batches).some((e) => e.name === 'verify_start')).toBe(true);
  const ev = allEvents(batches);
  expect(ev.find((e) => e.name === 'verify_start').meta).toEqual({ from: 'lock' });
  expect(ev.some((e) => e.name === 'sheet_open' && e.target === 'lock_wifi')).toBe(true);
  await clean(h);
});

test('OG8f caps: at most 60 events per device per day, 20 per batch, however many taps', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await allowEvents(h.context);
  const batches = recordBatches(h.mock);
  await ready(h.page);
  await openSheet(h.page, 'wifi');
  for (let round = 0; round < 5; round++) {
    await h.page.evaluate(() => { for (let i = 0; i < 30; i++) document.querySelector('#sh-wifi [data-copy]').click(); });
    await hideAndShow(h.page);
    await h.page.clock.fastForward(31000);
  }
  await expect.poll(() => allEvents(batches).length).toBeGreaterThan(30);
  await h.page.waitForTimeout(300);
  expect(allEvents(batches).length, 'events sent in a day').toBeLessThanOrEqual(60);
  expect(Math.max(...batches.map((b) => b.p_events.length))).toBeLessThanOrEqual(20);
  expect(batches.flatMap(problems)).toEqual([]);
  expect(JSON.parse(await ls(h.page, 'cg_trk_n')).n).toBeLessThanOrEqual(60);
  await clean(h);
});

test('OG8g section time is sent only for 3 s or more, as whole seconds', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await seed(h.context, PASS_PHONE);
  await allowEvents(h.context);
  const batches = recordBatches(h.mock);
  await ready(h.page);
  await h.page.waitForTimeout(3300);
  await h.page.evaluate(() => document.querySelector('#dots .dot[data-ch="1"]').click());
  await expect.poll(() => h.page.evaluate(() => document.querySelectorAll('.dot')[1].getAttribute('aria-current'))).toBe('true');
  await h.page.evaluate(() => document.querySelector('#dots .dot[data-ch="2"]').click()); // leaves 'house' after well under 3 s
  await expect.poll(() => h.page.evaluate(() => document.querySelectorAll('.dot')[2].getAttribute('aria-current'))).toBe('true');
  await hideAndShow(h.page);
  await expect.poll(() => batches.length).toBeGreaterThanOrEqual(1);
  const t = allEvents(batches).filter((e) => e.name === 'section_time');
  expect(t.map((e) => e.section)).toContain('welcome');
  expect(t.map((e) => e.section)).not.toContain('house');
  for (const e of t) { expect(Number.isInteger(e.value)).toBe(true); expect(e.value).toBeGreaterThanOrEqual(3); }
  await clean(h);
});

test('OG8h a failing send is silent and cheap: the page keeps working and shows no error', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await seed(h.context, PASS_PHONE);
  await allowEvents(h.context);
  h.mock.set('guide_track_v1', () => 'abort');
  await ready(h.page);
  await hideAndShow(h.page);
  await expect.poll(() => h.mock.callsOf('guide_track_v1').length).toBeGreaterThanOrEqual(1);
  await expect(h.page.locator('#toast.on')).toHaveCount(0);
  expect(h.errors).toEqual([]);
  await h.page.locator('#vchip').click();
  await expect(h.page.locator('#gate')).toBeVisible();
  await clean(h);
});

test('OG8i after 30 minutes away a second guide_open is queued', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await allowEvents(h.context);
  const batches = recordBatches(h.mock);
  await ready(h.page);
  await h.page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await h.page.clock.fastForward(31 * 60 * 1000);
  await h.page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
  await hideAndShow(h.page);
  await expect.poll(() => allEvents(batches).filter((e) => e.name === 'guide_open').length).toBe(2);
  await clean(h);
});

/* ---------- 9. exclusions: an excluded device sends nothing at all ---------- */
async function hitsAfterHide(h) {
  await ready(h.page);
  await openSheet(h.page, 'wifi');
  await h.page.evaluate(() => document.querySelector('#sh-wifi [data-copy]').click());
  await hideAndShow(h.page);
  await h.page.clock.fastForward(31000);
  await h.page.waitForTimeout(400);
  return h.mock.callsOf('guide_track_v1').length;
}
test('OG9a localhost: nothing is sent (no overrides)', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  recordBatches(h.mock);
  expect(await hitsAfterHide(h)).toBe(0);
  await clean(h);
});
test('OG9b an automated browser: nothing is sent, even off localhost (host override only)', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await allowEvents(h.context, { host: true, webdriver: false });
  recordBatches(h.mock);
  expect(await h.page.evaluate(() => navigator.webdriver)).toBe(true);
  expect(await hitsAfterHide(h)).toBe(0);
  await clean(h);
});
test('OG9c ?notrack=1 sets a sticky flag: nothing now, nothing on the next visit without the parameter', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await allowEvents(h.context);
  recordBatches(h.mock);
  await h.page.goto(URL_ROOT + '?notrack=1', { waitUntil: 'load' });
  await hideAndShow(h.page);
  await h.page.clock.fastForward(31000);
  await h.page.waitForTimeout(300);
  expect(h.mock.callsOf('guide_track_v1').length).toBe(0);
  expect(await ls(h.page, 'cg_staffdev')).toBe('1');
  expect(await hitsAfterHide(h)).toBe(0);
  await clean(h);
});
test('OG9d staff mode: nothing is sent', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await allowEvents(h.context);
  await seed(h.context, { ch_v2_isAdmin: 'true', ch_v2_verified: 'true', ch_v2_guestName: JSON.stringify('Staff'), ch_v2_token: JSON.stringify('tok-staff-1') });
  recordBatches(h.mock);
  expect(await hitsAfterHide(h)).toBe(0);
  expect(await ls(h.page, 'cg_staffdev')).toBe('1');
  await clean(h);
});
test('OG9e a staff sign-in empties what was queued and the flag survives sign-out', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await allowEvents(h.context);
  const batches = recordBatches(h.mock);
  await ready(h.page);
  await h.page.locator('#g-admin-link').click(); // the name page is already up
  await h.page.locator('#gpw').fill('4242');
  await h.page.locator('#g-pw-go').click();
  await h.page.locator('#gids [data-aid]').first().waitFor({ state: 'visible' });
  await h.page.locator('#gids [data-aid]').first().click();
  await expect(h.page.locator('#gate')).toBeHidden();
  await hideAndShow(h.page);
  await h.page.clock.fastForward(31000);
  await h.page.waitForTimeout(300);
  expect(batches.length, 'what was queued before the staff sign-in is never sent').toBe(0);
  expect(await ls(h.page, 'cg_staffdev')).toBe('1');
  await h.page.evaluate(() => document.querySelector('#signout').click());
  expect(await h.page.evaluate(() => localStorage.getItem('ch_v2_isAdmin'))).toBeNull();
  expect(await ls(h.page, 'cg_staffdev'), 'flag survives sign-out').toBe('1');
  await h.page.locator('#g-name').waitFor({ state: 'visible' });
  await h.page.locator('#gn').fill('Maria');
  await hideAndShow(h.page);
  await h.page.reload();
  await ready(h.page);
  await hideAndShow(h.page);
  await h.page.clock.fastForward(31000);
  await h.page.waitForTimeout(300);
  expect(batches.length, 'still nothing after sign-out and reload').toBe(0);
  await clean(h);
});
test('OG9f positive control: with the overrides and no exclusion the same steps send events', async ({ browser }) => {
  const h = await newPage(browser, { gate: false });
  await allowEvents(h.context);
  recordBatches(h.mock);
  expect(await hitsAfterHide(h)).toBeGreaterThan(0);
  await clean(h);
});

/* ---------- 10. layout: 375 and 320 ---------- */
for (const [w, hgt] of [[375, 667], [320, 568]]) {
  test(`OG10 ${w}px: no sideways scroll, new controls clear and at least 44 px, no console errors`, async ({ browser }) => {
    const h = await newPage(browser, { gate: false, width: w, height: hgt });
    await seed(h.context, PASS_PHONE);
    await ready(h.page);
    await h.page.waitForTimeout(600);
    const scroll = await h.page.evaluate(() => ({ doc: document.documentElement.scrollWidth - document.documentElement.clientWidth, body: document.body.scrollWidth - document.body.clientWidth, book: document.querySelector('#book').scrollWidth % document.querySelector('#book').clientWidth }));
    expect(scroll.doc).toBeLessThanOrEqual(0);
    expect(scroll.body).toBeLessThanOrEqual(0);
    await shot(h.page, `open-welcome-${w}.png`);
    // lock cards, contact tile and the gate's Keep browsing
    await openSheet(h.page, 'wifi');
    const lockBtn = await h.page.locator('#wifilock .locked button').boundingBox();
    expect(lockBtn.height).toBeGreaterThanOrEqual(44);
    await shot(h.page, `open-wifi-lock-${w}.png`);
    await h.page.evaluate(() => document.querySelector('.sheet.on [data-close]').click());
    // the contact tile lives in the concierge sheet: open it, bring the tile on screen and prove it is shown, tall enough and inside the viewport
    await openSheet(h.page, 'concierge');
    await h.page.evaluate(() => { document.querySelector('.sheet.on .calls').scrollIntoView({ block: 'center' }); });
    await h.page.waitForTimeout(300);
    await expect(h.page.locator('.sheet.on .calls [data-og-not]')).toBeVisible();
    const tile = await h.page.locator('.sheet.on .calls [data-og-not]').boundingBox();
    expect(tile.height).toBeGreaterThanOrEqual(44);
    expect(tile.y).toBeGreaterThanOrEqual(0);
    expect(tile.y + tile.height).toBeLessThanOrEqual(await h.page.evaluate(() => innerHeight));
    expect(tile.x + tile.width).toBeLessThanOrEqual(w);
    await shot(h.page, `open-contact-${w}.png`);
    await h.page.evaluate(() => document.querySelector('.sheet.on [data-close]').click());
    await openSheet(h.page, 'wifi');
    await h.page.locator('#wifilock .locked [data-open="verify"]').click(); // the lock card opens the name page
    await expect(h.page.locator('#gate')).toBeVisible();
    expect((await h.page.locator('#g-name-go').boundingBox()).height).toBeGreaterThanOrEqual(43.99); // sub-pixel rounding at 320 px
    const gscroll = await h.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(gscroll).toBeLessThanOrEqual(0);
    await shot(h.page, `open-gate-${w}.png`);
    expect(h.errors).toEqual([]);
    expect(h.consoleErrors).toEqual([]);
    await clean(h);
  });
}
