import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { TODAY, WIFI, TOK_NAME, TOK_STAFF, PASS, NOW_MS, newPage, ready, seed, stay, ls, addDays, nameStay } from './helpers.mjs';

/* Guide access (lane B): a staff-given guest pass, a remembered guest phone, a remembered staff phone.
   Every server call is answered by the mock in helpers.mjs (nothing leaves this machine). Invented names and keys only.
   A call the spec does not mock answers 404, which is what the page sees while the server part is not there. */
const KEY = 'b2'.repeat(32); // 64 hex, invented
const KEY2 = 'c3'.repeat(32);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = async (h) => { await h.context.close(); };
const calls = (h, fn) => h.mock.callsOf(fn);
const passUntil = (hours) => new Date(NOW_MS + hours * 3600e3).toISOString();
// 2026-11-25 12:00 in Manila is a Wednesday; +20 hours is Thursday 26 Nov, 8:00 am
const PASS20 = 'Thu 26 Nov, 8:00 am';
const nameSeed = (st = 'wait', extra = {}) => ({ cg_via: 'name', cg_pname: 'Jun', cg_pass: PASS, cg_nstate: st, cg_nat: String(NOW_MS - 60000), ...extra });
const passAnswer = (hours = 20) => () => ({ json: { ok: true, state: 'guest', pass_until: passUntil(hours) } });
const passSecrets = (h) => h.mock.set('guide_secrets_v1', (b) => (b.p_token === PASS
  ? { json: { ok: true, kind: 'pass', wifi_ssid: WIFI.ssid, wifi_password: WIFI.pass, onground_name: 'Demo host', onground_phone: '+639170000000' } }
  : { json: { ok: false } }));
const staffAnswer = (h, name = 'Lloyd') => h.mock.set('guide_staff_device_v1', (b) => (b.p_dev === KEY ? { json: { ok: true, token: TOK_STAFF, expires_at: new Date(NOW_MS + 12 * 3600e3).toISOString(), name } } : { json: { ok: false } }));
const openAnswer = (h, extra = {}) => h.mock.set('guide_device_open_v1', (b) => (b.p_dev === KEY ? { json: nameStay(extra) } : { json: { ok: true, state: 'guest' } }));
const toastText = (h) => h.page.locator('#toast');
const hideAndShow = async (page) => { for (const v of [true, false]) await page.evaluate((x) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => x }); document.dispatchEvent(new Event('visibilitychange')); }, v); };
const WIDTHS = [[320, 700], [375, 760], [375, 667]];

test.describe('the pass: notice and slim line', () => {
  test('GA1 a live pass shows the notice once, then the slim line; the ready message is in Ask for a hand; Wi-Fi opens with the pass', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, nameSeed());
    h.mock.set('guide_name_check_v1', passAnswer(20));
    passSecrets(h);
    await ready(h.page);
    await expect(h.page.locator('#g-pass')).toBeVisible();
    await expect(h.page.getByRole('heading', { name: 'You’re welcome in' })).toBeVisible();
    await expect(h.page.locator('#gpass-sub')).toHaveText(`Your host has opened the guide for you until ${PASS20}.To keep your access for your whole stay, kindly send your host a short message so we can confirm your booking.`);
    await expect(h.page.locator('#g-pass-host')).toBeVisible();
    await expect(h.page.getByRole('button', { name: 'Continue to my guide' })).toBeVisible();
    expect(await h.page.evaluate(() => document.querySelector('#g-name').hidden), 'the name box is not offered while a pass is live').toBe(true);
    await h.page.getByRole('button', { name: 'Continue to my guide' }).click();
    await expect(h.page.locator('#gate')).toBeHidden();
    await expect(h.page.locator('#notice')).toHaveText('Guest pass, until Thu 8:00 am. Message your host');
    await expect(h.page.locator('#wifilock .wfv')).toHaveText(WIFI.pass);
    expect(calls(h, 'guide_secrets_v1').map((c) => c.body.p_token), 'the pass, not a token, is sent').toEqual([PASS]);
    expect(await ls(h.page, 'ch_v2_token')).toBeNull();
    // the slim line opens Ask for a hand with the ready message
    await h.page.locator('#notice').click();
    await expect(h.page.locator('#sh-help.on')).toHaveCount(1);
    await expect(h.page.locator('#htpl')).toHaveText('Hello! This is Jun. Kindly confirm my guide access. My booking is under: ____');
    // picking a topic gives that topic's message back
    await h.page.locator('#htopic [data-h="ac"]').click();
    await expect(h.page.locator('#htpl')).toContainText('The aircon could use a look');
    expect(h.errors).toEqual([]);
    await clean(h);
  });

  test('GA2 the notice button opens Ask for a hand with the ready message; the notice does not come back on the next check in the same open', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, nameSeed());
    h.mock.set('guide_name_check_v1', passAnswer(20));
    passSecrets(h);
    await ready(h.page);
    await expect(h.page.locator('#g-pass')).toBeVisible();
    await h.page.locator('#g-pass-host').click();
    await expect(h.page.locator('#gate')).toBeHidden();
    await expect(h.page.locator('#sh-help.on')).toHaveCount(1);
    await expect(h.page.locator('#htpl')).toHaveText('Hello! This is Jun. Kindly confirm my guide access. My booking is under: ____');
    await h.page.keyboard.press('Escape');
    await h.page.clock.fastForward('00:11:00'); // the quiet check runs again
    await expect.poll(() => calls(h, 'guide_name_check_v1').length).toBeGreaterThan(1);
    await expect(h.page.locator('#gate')).toBeHidden();
    await expect(h.page.locator('#notice')).toContainText('Guest pass');
    await clean(h);
  });

  test('GA3 retype trap: with a pass live the name box is never offered, a verify tap lands on the notice', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, nameSeed());
    h.mock.set('guide_name_check_v1', passAnswer(20));
    passSecrets(h);
    await ready(h.page);
    await h.page.getByRole('button', { name: 'Continue to my guide' }).click();
    await h.page.evaluate(() => { const b = document.createElement('button'); b.dataset.open = 'verify'; b.id = 'tmp-verify'; document.body.appendChild(b); b.click(); });
    await expect(h.page.locator('#g-pass')).toBeVisible();
    expect(await h.page.evaluate(() => document.querySelector('#g-name').hidden)).toBe(true);
    expect(calls(h, 'guide_name_v1')).toEqual([]);
    await clean(h);
  });

  test('GA4 when the pass ends the slim line goes and the Wi-Fi locks again', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, nameSeed());
    h.mock.set('guide_name_check_v1', passAnswer(1));
    passSecrets(h);
    await ready(h.page);
    await h.page.getByRole('button', { name: 'Continue to my guide' }).click();
    await expect(h.page.locator('#wifilock .wfv')).toHaveText(WIFI.pass);
    h.mock.set('guide_name_check_v1', () => ({ json: { ok: true, state: 'closed' } }));
    await h.page.clock.fastForward('02:00:00');
    await expect(h.page.locator('#wifilock .wfv')).toHaveCount(0);
    await expect(h.page.locator('#notice')).toBeHidden();
    expect(await ls(h.page, 'cg_pu')).toBeNull();
    await clean(h);
  });

  test('GA5 a pass answer without pass_until (switch off, or no pass): no notice, no slim line, no secrets call', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, nameSeed());
    h.mock.set('guide_name_check_v1', () => ({ json: { ok: true, state: 'guest' } }));
    await ready(h.page);
    await expect.poll(() => calls(h, 'guide_name_check_v1').length).toBeGreaterThan(0);
    await expect(h.page.locator('#gate')).toBeHidden();
    await expect(h.page.locator('#g-pass')).toBeHidden();
    await expect(h.page.locator('#notice')).toBeHidden();
    expect(calls(h, 'guide_secrets_v1')).toEqual([]);
    await clean(h);
  });

  test('GA6 a pass that is revoked (the next answer has no pass_until) clears the line and the cached Wi-Fi', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, nameSeed());
    h.mock.set('guide_name_check_v1', passAnswer(20));
    passSecrets(h);
    await ready(h.page);
    await h.page.getByRole('button', { name: 'Continue to my guide' }).click();
    await expect(h.page.locator('#wifilock .wfv')).toHaveText(WIFI.pass);
    h.mock.set('guide_name_check_v1', () => ({ json: { ok: true, state: 'guest' } }));
    await h.page.clock.fastForward('00:11:00');
    await expect(h.page.locator('#wifilock .wfv')).toHaveCount(0);
    await expect(h.page.locator('#notice')).toBeHidden();
    await clean(h);
  });
});

test.describe('a closed phone asks once per open', () => {
  test('GA7 closed + a pass given later: the retry page gives way to the notice', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, nameSeed('closed'));
    h.mock.set('guide_name_check_v1', passAnswer(20));
    passSecrets(h);
    await ready(h.page);
    await expect(h.page.locator('#g-pass')).toBeVisible();
    expect(calls(h, 'guide_name_check_v1').length).toBe(1);
    expect(calls(h, 'guide_name_check_v1')[0].body).toEqual({ p_pass: PASS, p_need: true });
    await h.page.getByRole('button', { name: 'Continue to my guide' }).click();
    await expect(h.page.locator('#gate')).toBeHidden();
    expect(await ls(h.page, 'cg_nstate')).toBe('wait');
    await clean(h);
  });

  test('GA8 closed and still closed: one ask per open and at most one in 10 minutes', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, nameSeed('closed'));
    h.mock.set('guide_name_check_v1', () => ({ json: { ok: true, state: 'closed' } }));
    await ready(h.page);
    await expect(h.page.getByRole('heading', { name: 'Let’s try once more' })).toBeVisible();
    await expect.poll(() => calls(h, 'guide_name_check_v1').length).toBe(1);
    await h.page.clock.fastForward('00:05:00');
    await h.page.reload({ waitUntil: 'load' });
    await expect(h.page.getByRole('heading', { name: 'Let’s try once more' })).toBeVisible();
    await h.page.waitForTimeout(400);
    expect(calls(h, 'guide_name_check_v1').length, 'no second ask inside 10 minutes of the first').toBe(1);
    await clean(h);
  });

  test('GA9 closed with an old ask time: asks again on open', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, nameSeed('closed', { cg_cask: String(NOW_MS - 11 * 60000) }));
    h.mock.set('guide_name_check_v1', () => ({ json: { ok: true, state: 'closed' } }));
    await ready(h.page);
    await expect.poll(() => calls(h, 'guide_name_check_v1').length).toBe(1);
    await expect(h.page.getByRole('heading', { name: 'Let’s try once more' })).toBeVisible();
    await clean(h);
  });

  test('GA10 closed and an approved booking now matches: the stay opens', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, nameSeed('closed'));
    h.mock.set('guide_name_check_v1', () => ({ json: nameStay({ pass: PASS }) }));
    await ready(h.page);
    await expect(h.page.locator('#gate')).toBeHidden();
    expect(await ls(h.page, 'ch_v2_token')).toBe(JSON.stringify(TOK_NAME));
    await clean(h);
  });
});

test.describe('a remembered guest phone', () => {
  test('GA11 repeat guest: the key opens the stay that is open now, under a Welcome back card, then Welcome back, Maria', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, { cg_rd: KEY });
    h.mock.set('guide_device_open_v1', async (b) => { await sleep(700); return b.p_dev === KEY ? { json: nameStay() } : { json: { ok: true, state: 'guest' } }; });
    await ready(h.page);
    await expect(h.page.locator('#g-checking')).toBeVisible();
    await expect(h.page.locator('#gck-title')).toHaveText('Welcome back');
    expect(await h.page.evaluate(() => document.querySelector('#g-name').hidden), 'the name page is not shown while the key is tried').toBe(true);
    await expect(h.page.locator('#gate')).toBeHidden();
    await expect(toastText(h)).toHaveText('Welcome back, Maria');
    expect(await ls(h.page, 'ch_v2_verified')).toBe('true');
    expect(await ls(h.page, 'ch_v2_token')).toBe(JSON.stringify(TOK_NAME));
    expect(await ls(h.page, 'cg_pname')).toBe('Maria');
    expect(await ls(h.page, 'cg_pass')).toBe(PASS);
    expect(await ls(h.page, 'cg_nstate')).toBe('ok');
    expect(calls(h, 'guide_device_open_v1').map((c) => c.body)).toEqual([{ p_dev: KEY }]);
    expect(await ls(h.page, 'cg_rd')).toBe(KEY);
    expect(calls(h, 'guide_device_enrol_v1'), 'a phone that already has a key is not enrolled again').toEqual([]);
    await clean(h);
  });

  test('GA12 repeat guest after a finished stay: the farewell gives way to the new stay and the key stays', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, { cg_rd: KEY, ...stay({ ci: addDays(TODAY, -8), co: addDays(TODAY, -5) }) });
    openAnswer(h);
    await ready(h.page);
    await expect(toastText(h)).toHaveText('Welcome back, Maria');
    await expect(h.page.locator('#farewell-page')).toBeHidden();
    expect(await h.page.evaluate(() => document.documentElement.classList.contains('expired'))).toBe(false);
    expect(await ls(h.page, 'ch_v2_checkoutDate')).toBe(JSON.stringify(addDays(TODAY, 2)));
    expect(await ls(h.page, 'cg_rd')).toBe(KEY);
    await clean(h);
  });

  test('GA13 no stay is open for this key (state guest) or the call fails: the name page, exactly as today', async ({ browser }) => {
    for (const mode of ['guest', '404', 'hang']) {
      const h = await newPage(browser, { gate: false });
      await seed(h.context, { cg_rd: KEY });
      if (mode === 'guest') h.mock.set('guide_device_open_v1', () => ({ json: { ok: true, state: 'guest' } }));
      if (mode === 'hang') h.mock.set('guide_device_open_v1', () => 'hang');
      await ready(h.page);
      await expect(h.page.getByRole('heading', { name: 'Welcome to Your Sanctuary' })).toBeVisible({ timeout: 12000 });
      await expect(h.page.locator('#g-name')).toBeVisible();
      expect(await ls(h.page, 'ch_v2_token')).toBeNull();
      expect(await ls(h.page, 'cg_rd'), `${mode}: the key is kept`).toBe(KEY);
      await clean(h);
    }
  });

  test('GA14 a live stay on the phone: the key is not asked', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, { cg_rd: KEY, ...stay({ ci: addDays(TODAY, -1), co: addDays(TODAY, 2), token: TOK_NAME }) });
    openAnswer(h);
    await ready(h.page);
    await expect(h.page.locator('#gate')).toBeHidden();
    expect(calls(h, 'guide_device_open_v1')).toEqual([]);
    await clean(h);
  });

  test('GA15 a blocked name is not opened by the key', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, { cg_rd: KEY, ...nameSeed('blocked') });
    openAnswer(h);
    h.mock.set('guide_name_check_v1', () => ({ json: { ok: true, state: 'blocked' } }));
    await ready(h.page);
    await expect(h.page.locator('#g-blocked')).toBeVisible();
    expect(calls(h, 'guide_device_open_v1')).toEqual([]);
    await clean(h);
  });

  test('GA16 enrol once after a stay opens: the key is stored; a reload and a second stay do not enrol again', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    h.mock.set('guide_device_enrol_v1', () => ({ json: { ok: true, dev: KEY } }));
    await ready(h.page);
    await h.page.locator('#gn').fill('maria');
    await h.page.locator('#g-name-go').click();
    await expect(h.page.locator('#gate')).toBeHidden();
    await expect.poll(() => ls(h.page, 'cg_rd')).toBe(KEY);
    expect(calls(h, 'guide_device_enrol_v1').map((c) => c.body)).toEqual([{ p_token: TOK_NAME }]);
    await h.page.reload({ waitUntil: 'load' });
    await expect(h.page.locator('#gate')).toBeHidden();
    await h.page.waitForTimeout(400);
    expect(calls(h, 'guide_device_enrol_v1').length).toBe(1);
    await clean(h);
  });

  test('GA17 enrol answers nothing ({ok:true}): no key, one try per stay per 6 hours, the page is unchanged', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    h.mock.set('guide_device_enrol_v1', () => ({ json: { ok: true } }));
    await ready(h.page);
    await h.page.locator('#gn').fill('maria');
    await h.page.locator('#g-name-go').click();
    await expect(h.page.locator('#gate')).toBeHidden();
    await expect.poll(() => calls(h, 'guide_device_enrol_v1').length).toBe(1);
    expect(await ls(h.page, 'cg_rd')).toBeNull();
    await h.page.reload({ waitUntil: 'load' });
    await h.page.waitForTimeout(500);
    expect(calls(h, 'guide_device_enrol_v1').length).toBe(1);
    expect(h.errors).toEqual([]);
    await clean(h);
  });

  test('GA18 a code sign-in enrols the same way (the stay token is sent)', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    h.mock.set('guide_code_v1', () => ({ json: nameStay({ token: 'tok-code-1' }) }));
    h.mock.set('guide_secrets_v1', () => ({ json: { ok: true, kind: 'guest', wifi_ssid: WIFI.ssid, wifi_password: WIFI.pass, onground_name: 'Demo host', onground_phone: '+639170000000' } }));
    h.mock.set('guide_device_enrol_v1', () => ({ json: { ok: true, dev: KEY } }));
    await ready(h.page);
    await h.page.locator('#gn').fill('HM12345678');
    await h.page.locator('#g-name-go').click();
    await expect(h.page.locator('#gate')).toBeHidden();
    await expect.poll(() => ls(h.page, 'cg_rd')).toBe(KEY);
    expect(calls(h, 'guide_device_enrol_v1').map((c) => c.body)).toEqual([{ p_token: 'tok-code-1' }]);
    await clean(h);
  });

  test('GA19 a guest key never opens for staff: staff mode on the phone skips the enrol call', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, { ch_v2_isAdmin: 'true', ch_v2_verified: 'true', ch_v2_guestName: JSON.stringify('Lloyd'), ch_v2_firstSeenMs: String(NOW_MS - 1e7), ch_v2_token: JSON.stringify(TOK_STAFF) });
    h.mock.set('guide_device_enrol_v1', () => ({ json: { ok: true, dev: KEY } }));
    await ready(h.page);
    await h.page.waitForTimeout(500);
    expect(calls(h, 'guide_device_enrol_v1')).toEqual([]);
    expect(await ls(h.page, 'cg_rd')).toBeNull();
    await clean(h);
  });
});

test.describe('sign out, and a stay that ends, and the key', () => {
  test('GA20 Sign out calls forget for the key and wipes it', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, { cg_rd: KEY, ...stay({ ci: addDays(TODAY, -1), co: addDays(TODAY, 2), token: TOK_NAME }) });
    h.mock.set('guide_device_forget_v1', () => ({ json: { ok: true } }));
    await ready(h.page);
    await expect(h.page.locator('#signout')).toHaveText('Sign out and forget this phone');
    await h.page.evaluate(() => document.querySelector('#signout').click());
    await expect.poll(() => calls(h, 'guide_device_forget_v1').length).toBe(1);
    expect(calls(h, 'guide_device_forget_v1')[0].body).toEqual({ p_dev: KEY });
    expect(await ls(h.page, 'cg_rd')).toBeNull();
    expect(await ls(h.page, 'cg_rf')).toBeNull();
    await expect(h.page.getByRole('heading', { name: 'Welcome to Your Sanctuary' })).toBeVisible();
    await clean(h);
  });

  test('GA21 Sign out with the server out of reach: the phone forgets at once, the call is kept and retried at the next open', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, { cg_rd: KEY, ...stay({ ci: addDays(TODAY, -1), co: addDays(TODAY, 2), token: TOK_NAME }) });
    h.mock.set('guide_device_forget_v1', () => 'abort');
    await ready(h.page);
    await h.page.evaluate(() => document.querySelector('#signout').click());
    expect(await ls(h.page, 'cg_rd')).toBeNull();
    await expect.poll(() => ls(h.page, 'cg_rf')).toBe(JSON.stringify([KEY]));
    h.mock.set('guide_device_forget_v1', () => ({ json: { ok: true } }));
    const before = calls(h, 'guide_device_forget_v1').length;
    await h.page.reload({ waitUntil: 'load' });
    await expect.poll(() => calls(h, 'guide_device_forget_v1').length).toBe(before + 1);
    await expect.poll(() => ls(h.page, 'cg_rf')).toBeNull();
    await clean(h);
  });

  test('GA22 Sign out forgets a staff key too (one phone, one label)', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, { cg_sd: KEY2, ch_v2_isAdmin: 'true', ch_v2_verified: 'true', ch_v2_guestName: JSON.stringify('Lloyd'), ch_v2_firstSeenMs: String(NOW_MS - 1e7), ch_v2_token: JSON.stringify(TOK_STAFF) });
    h.mock.set('guide_device_forget_v1', () => ({ json: { ok: true } }));
    await ready(h.page);
    await h.page.evaluate(() => document.querySelector('#signout').click());
    await expect.poll(() => calls(h, 'guide_device_forget_v1').length).toBe(1);
    expect(calls(h, 'guide_device_forget_v1')[0].body).toEqual({ p_dev: KEY2 });
    expect(await ls(h.page, 'cg_sd')).toBeNull();
    await clean(h);
  });

  test('GA23 an expired stay and clearStay do NOT wipe the keys', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, { cg_rd: KEY, cg_sd: KEY2, ...stay({ ci: addDays(TODAY, -8), co: addDays(TODAY, -5) }) });
    h.mock.set('guide_device_open_v1', () => ({ json: { ok: true, state: 'guest' } }));
    h.mock.set('guide_staff_device_v1', () => ({ json: { ok: false, waiting: true } }));
    await ready(h.page);
    await expect(h.page.locator('#farewell-page')).toBeVisible();
    expect(await ls(h.page, 'cg_rd')).toBe(KEY);
    expect(await ls(h.page, 'cg_sd')).toBe(KEY2);
    await h.page.evaluate(() => document.querySelector('#pclear').click()); // clearStay()
    expect(await ls(h.page, 'ch_v2_verified')).toBeNull();
    expect(await ls(h.page, 'cg_rd')).toBe(KEY);
    expect(await ls(h.page, 'cg_sd')).toBe(KEY2);
    expect(calls(h, 'guide_device_forget_v1')).toEqual([]);
    await clean(h);
  });

  test('GA24 Verify here (the farewell) forgets the guest key only', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, { cg_rd: KEY, cg_sd: KEY2, ...stay({ ci: addDays(TODAY, -8), co: addDays(TODAY, -5) }) });
    h.mock.set('guide_device_open_v1', () => ({ json: { ok: true, state: 'guest' } }));
    h.mock.set('guide_staff_device_v1', () => ({ json: { ok: false, waiting: true } }));
    h.mock.set('guide_device_forget_v1', () => ({ json: { ok: true } }));
    await ready(h.page);
    await expect(h.page.locator('#farewell-page')).toBeVisible();
    await h.page.locator('#fw-reverify').click();
    await expect.poll(() => calls(h, 'guide_device_forget_v1').length).toBe(1);
    expect(calls(h, 'guide_device_forget_v1')[0].body).toEqual({ p_dev: KEY });
    expect(await ls(h.page, 'cg_rd')).toBeNull();
    expect(await ls(h.page, 'cg_sd')).toBe(KEY2);
    await clean(h);
  });
});

test.describe('a remembered staff phone', () => {
  test('GA25 staff key: opens with no code and no name, Welcome back, Lloyd, with Wi-Fi from the staff session', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, { cg_sd: KEY });
    h.mock.set('guide_staff_device_v1', async (b) => { await sleep(600); return b.p_dev === KEY ? { json: { ok: true, token: TOK_STAFF, expires_at: new Date(NOW_MS + 12 * 3600e3).toISOString(), name: 'Lloyd' } } : { json: { ok: false } }; });
    await ready(h.page);
    await expect(h.page.locator('#gck-title')).toHaveText('Welcome back');
    await expect(h.page.locator('#gate')).toBeHidden();
    await expect(toastText(h)).toHaveText('Welcome back, Lloyd');
    expect(await ls(h.page, 'ch_v2_isAdmin')).toBe('true');
    expect(await ls(h.page, 'ch_v2_token')).toBe(JSON.stringify(TOK_STAFF));
    expect(await ls(h.page, 'ch_v2_guestName')).toBe(JSON.stringify('Lloyd'));
    await expect(h.page.locator('#wifilock .wfv')).toHaveText(WIFI.pass);
    expect(calls(h, 'guide_staff_device_v1').map((c) => c.body)).toEqual([{ p_dev: KEY }]);
    await clean(h);
  });

  test('GA26 both keys on one phone: the staff key is tried first and the guest key is not asked after it opens', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, { cg_sd: KEY, cg_rd: KEY2 });
    staffAnswer(h);
    h.mock.set('guide_device_open_v1', () => ({ json: nameStay() }));
    await ready(h.page);
    await expect(toastText(h)).toHaveText('Welcome back, Lloyd');
    expect(calls(h, 'guide_device_open_v1')).toEqual([]);
    await clean(h);
  });

  test('GA27 staff key not approved yet (waiting) or unknown: one call only (staff key), then the name page', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, { cg_sd: KEY, cg_rd: KEY2 });
    h.mock.set('guide_staff_device_v1', () => ({ json: { ok: false, waiting: true } }));
    h.mock.set('guide_device_open_v1', () => ({ json: { ok: true, state: 'guest' } }));
    await ready(h.page);
    await expect(h.page.getByRole('heading', { name: 'Welcome to Your Sanctuary' })).toBeVisible();
    expect(calls(h, 'guide_staff_device_v1').length).toBe(1);
    expect(calls(h, 'guide_device_open_v1').length, 'never both keys in one open (plan)').toBe(0);
    expect(await ls(h.page, 'ch_v2_isAdmin')).toBeNull();
    expect(await ls(h.page, 'cg_sd')).toBe(KEY);
    await clean(h);
  });

  test('GA28 staff mode on the phone with its 12 hours over: the staff key renews the token quietly', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, { cg_sd: KEY, ch_v2_isAdmin: 'true', ch_v2_verified: 'true', ch_v2_guestName: JSON.stringify('Lloyd'), ch_v2_firstSeenMs: String(NOW_MS - 1e7) });
    staffAnswer(h);
    await ready(h.page);
    await expect.poll(() => ls(h.page, 'ch_v2_token')).toBe(JSON.stringify(TOK_STAFF));
    await expect(h.page.locator('#gate')).toBeHidden();
    await clean(h);
  });

  test('GA29 after the staff code and a picked name: one quiet request, the key is stored, one toast', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    h.mock.set('guide_staff_device_request_v1', () => ({ json: { ok: true, dev: KEY } }));
    await ready(h.page);
    await h.page.locator('#g-admin-link').click();
    await h.page.locator('#gpw').fill('4242');
    await h.page.locator('#g-pw-go').click();
    await h.page.locator('[data-aid="Lloyd"]').click();
    await expect(h.page.locator('#gate')).toBeHidden();
    await expect.poll(() => ls(h.page, 'cg_sd')).toBe(KEY);
    expect(calls(h, 'guide_staff_device_request_v1').map((c) => c.body)).toEqual([{ p_token: TOK_STAFF, p_name: 'Lloyd' }]);
    await expect(toastText(h)).toHaveText('We’ve asked an admin to remember this phone.');
    expect(await ls(h.page, 'ch_v2_isAdmin')).toBe('true');
    await clean(h);
  });

  test('GA30 the request answers nothing, or the phone already has a key: no key, no extra toast, no second request', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    h.mock.set('guide_staff_device_request_v1', () => ({ json: { ok: true } }));
    await ready(h.page);
    await h.page.locator('#g-admin-link').click();
    await h.page.locator('#gpw').fill('4242');
    await h.page.locator('#g-pw-go').click();
    await h.page.locator('[data-aid="Marifel"]').click();
    await expect(h.page.locator('#gate')).toBeHidden();
    await expect.poll(() => calls(h, 'guide_staff_device_request_v1').length).toBe(1);
    expect(await ls(h.page, 'cg_sd')).toBeNull();
    await h.page.waitForTimeout(2300);
    await expect(toastText(h)).not.toHaveText('We’ve asked an admin to remember this phone.');
    await clean(h);
    const g = await newPage(browser, { gate: false });
    await seed(g.context, { cg_sd: KEY });
    g.mock.set('guide_staff_device_v1', () => ({ json: { ok: false, waiting: true } }));
    await ready(g.page);
    await g.page.locator('#g-admin-link').click();
    await g.page.locator('#gpw').fill('4242');
    await g.page.locator('#g-pw-go').click();
    await g.page.locator('[data-aid="Lloyd"]').click();
    await expect(g.page.locator('#gate')).toBeHidden();
    await g.page.waitForTimeout(300);
    expect(calls(g, 'guide_staff_device_request_v1')).toEqual([]);
    await clean(g);
  });
});

test.describe('switches off: the page behaves as today', () => {
  test('GA31 every new call answers nothing: the name page, no toast, nothing stored, a typed name opens a stay as before', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, { cg_rd: KEY, cg_sd: KEY2 });
    h.mock.set('guide_staff_device_v1', () => ({ json: { ok: false } }));
    h.mock.set('guide_device_open_v1', () => ({ json: { ok: true, state: 'guest' } }));
    h.mock.set('guide_device_enrol_v1', () => ({ json: { ok: true } }));
    await ready(h.page);
    await expect(h.page.getByRole('heading', { name: 'Welcome to Your Sanctuary' })).toBeVisible();
    await expect(toastText(h)).not.toHaveClass(/on/);
    for (const k of ['ch_v2_token', 'ch_v2_verified', 'ch_v2_isAdmin', 'cg_pname', 'cg_pu']) expect(await ls(h.page, k), k).toBeNull();
    await h.page.locator('#gn').fill('maria');
    await h.page.locator('#g-name-go').click();
    await expect(h.page.locator('#gate')).toBeHidden();
    await expect(toastText(h)).toHaveText('Welcome, Maria');
    expect(await ls(h.page, 'cg_rd')).toBe(KEY);
    expect(await ls(h.page, 'cg_sd')).toBe(KEY2);
    expect(h.errors).toEqual([]);
    await clean(h);
  });

  test('GA32 no key on the phone: not one new call is made, before or after a stay opens by name', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    h.mock.set('guide_device_enrol_v1', () => ({ json: { ok: true } }));
    await ready(h.page);
    await expect(h.page.locator('#g-name')).toBeVisible();
    expect(h.mock.calls.filter((c) => /device/.test(c.fn))).toEqual([]);
    await h.page.locator('#gn').fill('maria');
    await h.page.locator('#g-name-go').click();
    await expect(h.page.locator('#gate')).toBeHidden();
    await h.page.waitForTimeout(300);
    // the only new call is the one enrol try after a stay opens (answered {ok:true} when the switch is off)
    expect(h.mock.calls.filter((c) => /device/.test(c.fn)).map((c) => c.fn)).toEqual(['guide_device_enrol_v1']);
    await clean(h);
  });

  test('GA33 name page wording: the new sentence under the box; Sign out label', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await ready(h.page);
    await expect(h.page.locator('#gn-note')).toHaveText('Kindly use the name on your booking. We use it to find your stay and to remember this phone for your next visit.');
    await expect(h.page.locator('#signout')).toHaveText('Sign out and forget this phone');
    await clean(h);
  });
});

test.describe('fix round 1', () => {
  test('GA36 GB-2 the Welcome back card promises nothing it may not do: "One moment, please."', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, { cg_rd: KEY });
    h.mock.set('guide_device_open_v1', async () => { await sleep(900); return { json: { ok: true, state: 'guest' } }; });
    await ready(h.page);
    await expect(h.page.locator('#g-checking')).toBeVisible();
    await expect(h.page.locator('#gck-title')).toHaveText('Welcome back');
    await expect(h.page.locator('#gck-sub')).toHaveText('One moment, please.');
    await clean(h);
  });

  test('GA37 GB-3 with a pass live, "Try another name" on a wait card shows the name box', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, nameSeed());
    h.mock.set('guide_name_check_v1', passAnswer(20));
    await ready(h.page);
    await h.page.getByRole('button', { name: 'Continue to my guide' }).click();
    await h.page.evaluate(() => { const d = document.createElement('div'); d.className = 'card c waitc'; d.innerHTML = '<button class="btn wbtn" id="tmp-try" data-open="verify">Try another name</button>'; document.body.appendChild(d); document.querySelector('#tmp-try').click(); });
    await expect(h.page.locator('#g-name')).toBeVisible();
    await expect(h.page.locator('#g-pass')).toBeHidden();
    await expect(h.page.locator('#gn')).toBeVisible();
    await clean(h);
  });

  test('GA38 GB-5 the staff request key is handed back when the phone signs out while the call is out', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    h.mock.set('guide_staff_device_request_v1', async () => { await sleep(1200); return { json: { ok: true, dev: KEY } }; });
    h.mock.set('guide_device_forget_v1', () => ({ json: { ok: true } }));
    await ready(h.page);
    await h.page.locator('#g-admin-link').click();
    await h.page.locator('#gpw').fill('4242');
    await h.page.locator('#g-pw-go').click();
    await h.page.locator('[data-aid="Lloyd"]').click();
    await expect(h.page.locator('#gate')).toBeHidden();
    await h.page.evaluate(() => document.querySelector('#signout').click());
    await expect.poll(() => calls(h, 'guide_device_forget_v1').map((c) => c.body)).toEqual([{ p_dev: KEY }]);
    expect(await ls(h.page, 'cg_sd')).toBeNull();
    await clean(h);
  });

  test('GA39 GB-7 a phone-key open is tracked as method "device", not "approved"', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await h.context.addInitScript(() => { window.__cgTrk = { host: true, webdriver: true }; });
    await seed(h.context, { cg_rd: KEY });
    const batches = [];
    h.mock.set('guide_track_v1', (b) => { batches.push(b); return { json: { ok: true, stored: (b.p_events || []).length } }; });
    openAnswer(h);
    await ready(h.page);
    await expect(toastText(h)).toHaveText('Welcome back, Maria');
    await h.page.waitForTimeout(300);
    await hideAndShow(h.page);
    const vo = () => batches.flatMap((b) => b.p_events).filter((e) => e.name === 'verify_ok');
    await expect.poll(() => vo().length).toBeGreaterThanOrEqual(1);
    expect(vo().map((e) => e.meta.method)).toEqual(['device']);
    await clean(h);
  });

  test('GA40 GB-8 a pass found while the guest reads a sheet does not close the sheet', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, nameSeed());
    h.mock.set('guide_name_check_v1', async () => { await sleep(1500); return { json: { ok: true, state: 'guest', pass_until: passUntil(20) } }; });
    await ready(h.page);
    await h.page.evaluate(() => document.querySelector('[data-open="help"]').click());
    await expect(h.page.locator('#sh-help.on')).toHaveCount(1);
    await expect.poll(() => calls(h, 'guide_name_check_v1').length).toBe(1);
    await h.page.waitForTimeout(2200);
    await expect(h.page.locator('#sh-help.on')).toHaveCount(1);
    await expect(h.page.locator('#g-pass')).toBeHidden();
    await clean(h);
  });
});

test.describe('measures', () => {
  const rows = [];
  test.afterAll(() => {
    const out = process.env.GA_MEASURE_OUT || 'out/guide-access-measures.json';
    try { fs.mkdirSync('out', { recursive: true }); fs.writeFileSync(out, JSON.stringify(rows, null, 1)); } catch { /* the folder is not writable: the asserts above still ran */ }
  });
  for (const [w, hgt] of WIDTHS) {
    test(`GA34 ${w}x${hgt}: pass notice, slim line, name page, welcome back, sign-out button: no sideways scroll, taps >= 44 px, notice fits`, async ({ browser }) => {
      const h = await newPage(browser, { gate: false, width: w, height: hgt });
      await seed(h.context, nameSeed());
      h.mock.set('guide_name_check_v1', passAnswer(20));
      passSecrets(h);
      await ready(h.page);
      await expect(h.page.locator('#g-pass')).toBeVisible();
      const measure = (sel) => h.page.evaluate((s) => {
        const vis = [...document.querySelectorAll(s)].filter((e) => e.getClientRects().length);
        return { over: document.documentElement.scrollWidth - innerWidth, small: vis.filter((e) => e.getBoundingClientRect().height < 44).map((e) => (e.id || e.textContent || '').trim().slice(0, 30)), n: vis.length, below: vis.filter((e) => e.getBoundingClientRect().bottom > innerHeight).map((e) => (e.id || e.textContent || '').trim().slice(0, 30)) };
      }, sel);
      const notice = await measure('#g-pass button, #g-pass a');
      rows.push({ width: w, height: hgt, screen: 'pass notice', overflow: notice.over, small_taps: notice.small, controls: notice.n, below_fold: notice.below });
      expect(notice.over, 'no sideways scroll').toBeLessThanOrEqual(0);
      expect(notice.small).toEqual([]);
      expect(notice.n).toBe(2);
      await h.page.getByRole('button', { name: 'Continue to my guide' }).click();
      await expect(h.page.locator('#notice')).toBeVisible();
      const line = await measure('#notice');
      rows.push({ width: w, height: hgt, screen: 'slim line', overflow: line.over, small_taps: line.small });
      expect(line.over).toBeLessThanOrEqual(0);
      expect(line.small).toEqual([]);
      await h.page.evaluate(() => document.querySelector('#signout').click());
      await expect(h.page.locator('#g-name')).toBeVisible();
      const nameP = await measure('#g-name button, #g-name a, #g-name input');
      const noteBox = await h.page.evaluate(() => { const e = document.querySelector('#gn-note'); const r = e.getBoundingClientRect(); return { over: e.scrollWidth - e.clientWidth, bottom: r.bottom, h: innerHeight }; });
      rows.push({ width: w, height: hgt, screen: 'name page', overflow: nameP.over, small_taps: nameP.small, below_fold: nameP.below, note_bottom: noteBox.bottom });
      expect(nameP.over).toBeLessThanOrEqual(0);
      expect(nameP.small).toEqual([]);
      expect(noteBox.over).toBeLessThanOrEqual(0);
      await clean(h);
    });

    test(`GA35 ${w}x${hgt}: Welcome back card and the Sign out button`, async ({ browser }) => {
      const h = await newPage(browser, { gate: false, width: w, height: hgt });
      await seed(h.context, { cg_rd: KEY });
      h.mock.set('guide_device_open_v1', async () => { await sleep(1500); return { json: nameStay() }; });
      await ready(h.page);
      await expect(h.page.locator('#g-checking')).toBeVisible();
      const m = await h.page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, title: document.querySelector('#gck-title').textContent }));
      expect(m.over).toBeLessThanOrEqual(0);
      expect(m.title).toBe('Welcome back');
      await expect(h.page.locator('#gate')).toBeHidden();
      await h.page.evaluate(() => document.querySelector('[data-open="settings"], [data-open="more"], #stagebtn') && 0);
      const so = await h.page.evaluate(() => { const b = document.querySelector('#signout'); const sheet = b.closest('.sheet'); sheet.classList.add('on'); document.body.classList.add('open-s'); const r = b.getBoundingClientRect(); const out = { over: document.documentElement.scrollWidth - innerWidth, h: Math.round(r.height), w: Math.round(r.width), clip: b.scrollWidth - b.clientWidth }; sheet.classList.remove('on'); document.body.classList.remove('open-s'); return out; });
      rows.push({ width: w, height: hgt, screen: 'sign out button', overflow: so.over, height_px: so.h, width_px: so.w, clip: so.clip });
      expect(so.over).toBeLessThanOrEqual(0);
      expect(so.h).toBeGreaterThanOrEqual(44);
      expect(so.clip).toBeLessThanOrEqual(0);
      await clean(h);
    });
  }
});
