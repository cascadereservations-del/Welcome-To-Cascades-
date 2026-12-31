import { test, expect } from '@playwright/test';
import { TODAY, WIFI, TOK_NAME, PASS, newPage, ready, seed, stay, ls, addDays, nameStay } from './helpers.mjs';

/* D-471 lane B: the guide opens on one name page. Every server call is answered by the mock in helpers.mjs (nothing leaves this machine). Invented names only. */
const WAIT_WIFI = 'Thank you for your patience while we find your booking. Your Wi-Fi details will appear here as soon as we do, from 3 days before you arrive. If you booked on Airbnb, they’re also in your check-in message there.';
const WAIT_DOOR = 'Thank you for your patience while we find your booking. Your door guide will appear here as soon as we do, from 3 days before you arrive. If you booked on Airbnb, it’s also in your check-in message there.';
const WAIT_OFF = 'It looks like you’re offline. We’ll find your booking as soon as you’re connected again.';
const NAME_CALLS = (h) => h.mock.callsOf('guide_name_v1');
const clean = async (h) => { await h.context.close(); };
const WIDTHS = [320, 375];

const fillGo = async (page, text) => { await page.locator('#gn').fill(text); await page.locator('#g-name-go').click(); };
/** Open a sheet by its data-open key. */
const openSheet = async (page, n) => { await page.evaluate((k) => document.querySelector(`[data-open="${k}"]`).click(), n); await expect(page.locator(`#sh-${n}.on`)).toHaveCount(1); };
const closeSheets = async (page) => { await page.keyboard.press('Escape'); await expect(page.locator('.sheet.on')).toHaveCount(0); };
const guestAnswer = (h) => h.mock.set('guide_name_v1', () => ({ json: { ok: true, state: 'guest', pass: PASS } }));

test.describe('first open', () => {
  for (const w of WIDTHS) {
    test(`NG1 the name page opens first at ${w}px: wording, one box, one button, no server call`, async ({ browser }) => {
      const h = await newPage(browser, { width: w, gate: false });
      await ready(h.page);
      const g = h.page.locator('#gate');
      await expect(g).toBeVisible();
      await expect(h.page.getByRole('dialog')).toBeVisible();
      await expect(h.page.getByRole('heading', { name: 'Welcome to Your Sanctuary' })).toBeVisible();
      await expect(h.page.locator('#gn-sub')).toHaveText('We’re so glad you’re here.May we have your name, please?');
      await expect(h.page.getByLabel('NAME ON THE BOOKING')).toBeVisible();
      await expect(h.page.locator('#gn')).toHaveAttribute('placeholder', 'Your first name');
      await expect(h.page.locator('#gn-note')).toHaveText('Kindly use the name on your booking. We use it to find your stay and to remember this phone for your next visit.');
      await expect(h.page.getByRole('button', { name: 'Open my guide' })).toBeVisible();
      await expect(h.page.getByRole('button', { name: 'Staff · Admin' })).toBeVisible();
      await expect(h.page.locator('#gn-extra')).toBeHidden();
      await expect(h.page.locator('#g-name-host')).toBeHidden();
      // no Keep browsing, no code box, no date, no letter
      for (const gone of ['#gcode', '#gdate', '#ginit', '#g-guide-back', '#g-code-date', '#g-guest']) await expect(h.page.locator(gone)).toHaveCount(gone === '#gcode' ? 1 : 0);
      await expect(h.page.locator('#gcode')).toBeHidden();
      expect(await h.page.evaluate(() => document.querySelector('#book').inert), 'the guide behind is inert').toBe(true);
      expect(h.mock.calls.filter((c) => /^guide_(name|code|session|secrets)/.test(c.fn) || c.fn === 'verify_booking')).toEqual([]);
      const m = await h.page.evaluate(() => {
        const vis = [...document.querySelectorAll('#g-name button, #g-name a, #g-name input')].filter((e) => e.offsetParent !== null);
        return { over: document.documentElement.scrollWidth - innerWidth, small: vis.filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.id || e.textContent), n: vis.length };
      });
      expect(m.over, 'no sideways scroll').toBeLessThanOrEqual(0);
      expect(m.small, 'every control is at least 44 px tall').toEqual([]);
      expect(m.n).toBe(3);
      expect(h.errors).toEqual([]);
      await clean(h);
    });
  }

  test('NG2 the box: 16 px (no iOS zoom), centred, right keyboard attributes, 40 characters', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await ready(h.page);
    const a = await h.page.locator('#gn').evaluate((e) => ({ fs: getComputedStyle(e).fontSize, ta: getComputedStyle(e).textAlign, ac: e.autocomplete, cap: e.getAttribute('autocapitalize'), cor: e.getAttribute('autocorrect'), sp: e.spellcheck, eh: e.enterKeyHint, ml: e.maxLength, type: e.type }));
    expect(a).toEqual({ fs: '16px', ta: 'center', ac: 'given-name', cap: 'words', cor: 'off', sp: false, eh: 'go', ml: 40, type: 'text' });
    await clean(h);
  });

  test('NG3 desktop: focus starts in the box and Tab goes box, Open my guide, Staff link', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await h.context.addInitScript(() => { window.__f = []; addEventListener('focusin', (e) => window.__f.push(e.target.id), true); });
    await ready(h.page);
    // the page puts focus in the box on load. (Headless pages that load in parallel lose it again a few ms later with no related target, so the load-time focus is asserted as an event; the Tab order is then checked from a real click.)
    await expect.poll(() => h.page.evaluate(() => window.__f.includes('gn'))).toBe(true);
    await h.page.locator('#gn').click();
    await expect(h.page.locator('#gn')).toBeFocused();
    await h.page.keyboard.press('Tab');
    await expect(h.page.locator('#g-name-go')).toBeFocused();
    await h.page.keyboard.press('Tab');
    await expect(h.page.locator('#g-admin-link')).toBeFocused();
    await clean(h);
  });

  test('NG4 touch screen: no autofocus on first open (the photo and greeting are seen first), no keyboard', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 760 }, hasTouch: true, isMobile: true, timezoneId: 'Asia/Manila' });
    const { installMocks } = await import('./helpers.mjs');
    const mock = await installMocks(context);
    const page = await context.newPage();
    await page.clock.install({ time: new Date('2026-11-25T12:00:00+08:00') });
    await page.goto(`http://127.0.0.1:${process.env.GUIDE_V9_PORT || 4391}/index.html`);
    await expect(page.locator('#gate')).toBeVisible();
    await page.clock.runFor(500);
    expect(await page.evaluate(() => document.activeElement && document.activeElement.id)).not.toBe('gn');
    expect(mock.calls.length).toBeGreaterThanOrEqual(0);
    await context.close();
  });
});

test.describe('typing and sending', () => {
  test('NG5 empty and one-letter submit: no call, a role=alert line, focus back in the box, aria-invalid', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await ready(h.page);
    for (const t of ['', '   ', 'M', '1', '12 3']) {
      await h.page.locator('#gn').fill(t);
      await h.page.locator('#g-name-go').click();
      const err = h.page.getByRole('alert').filter({ hasText: 'Please enter your first name to continue.' });
      await expect(err).toBeVisible();
      await expect(h.page.locator('#gn')).toBeFocused();
      await expect(h.page.locator('#gn')).toHaveAttribute('aria-invalid', 'true');
    }
    expect(NAME_CALLS(h)).toEqual([]);
    await h.page.locator('#gn').fill('Ma');
    await expect(h.page.locator('#gnerr')).toBeHidden();
    await expect(h.page.locator('#gn')).not.toHaveAttribute('aria-invalid', 'true');
    await clean(h);
  });

  test('NG6 Enter submits; a clear match signs in: toast, stay, token, pass, secrets, no gate left', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await ready(h.page);
    await h.page.locator('#gn').fill('maria');
    await h.page.keyboard.press('Enter');
    await expect(h.page.locator('#toast')).toHaveText('Welcome, Maria');
    await expect(h.page.locator('#gate')).toBeHidden();
    expect(NAME_CALLS(h).length).toBe(1);
    const body = NAME_CALLS(h)[0].body;
    expect(Object.keys(body).sort()).toEqual(['p_device', 'p_name']);
    expect(body.p_name).toBe('maria');
    expect(body.p_device).toMatch(/^[0-9a-f]{32}$/);
    expect(JSON.parse(await ls(h.page, 'ch_v2_token'))).toBe(TOK_NAME);
    expect(await ls(h.page, 'cg_pass')).toBe(PASS);
    expect(await ls(h.page, 'cg_via')).toBe('name');
    expect(await ls(h.page, 'cg_nstate')).toBe('ok');
    expect(JSON.parse(await ls(h.page, 'ch_v2_checkinDate'))).toBe(addDays(TODAY, -1));
    expect(JSON.parse(await ls(h.page, 'ch_v2_checkoutDate'))).toBe(addDays(TODAY, 2));
    expect(JSON.parse(await ls(h.page, 'ch_v2_nights'))).toBe(3);
    await openSheet(h.page, 'wifi');
    await expect(h.page.locator('#wifilock')).toContainText(WIFI.pass);
    expect(h.mock.callsOf('guide_secrets_v1')[0].body).toEqual({ p_token: TOK_NAME });
    expect(h.mock.callsOf('guide_session_v1')).toEqual([]);
    expect(h.mock.callsOf('guide_code_v1')).toEqual([]);
    await clean(h);
  });

  test('NG7 the page never keeps the pass or the name in the address bar, a cookie or the page source', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await ready(h.page);
    await fillGo(h.page, 'Maria');
    await expect(h.page.locator('#gate')).toBeHidden();
    const where = await h.page.evaluate((p) => ({ url: location.href, cookie: document.cookie, ss: JSON.stringify(Object.entries(sessionStorage)), src: document.documentElement.outerHTML.includes(p) }), PASS);
    expect(where.url).not.toContain(PASS);
    expect(where.cookie).not.toContain(PASS);
    expect(where.ss).not.toContain(PASS);
    expect(where.src).toBe(false);
    await clean(h);
  });

  test('NG8 forty characters at most are sent; the greeting and the toast use the first word, 20 characters at most', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    guestAnswer(h);
    await ready(h.page);
    const long = 'Abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz abc';
    await h.page.locator('#gn').fill(long);
    expect(await h.page.locator('#gn').inputValue()).toBe(long.slice(0, 40)); // maxlength 40 in a real keyboard; fill() honours it
    await h.page.locator('#g-name-go').click();
    await expect(h.page.locator('#gate')).toBeHidden();
    expect(NAME_CALLS(h)[0].body.p_name).toBe(long.slice(0, 40));
    const greet = await h.page.locator('#greet').textContent();
    expect(greet).toContain('Abcdefghijklmnopqrst'); // 20 letters
    expect(greet).not.toContain('Abcdefghijklmnopqrstu');
    expect(await h.page.locator('#greet').evaluate((e) => getComputedStyle(e).overflowWrap)).toBe('anywhere');
    await clean(h);
  });

  test('NG9 a typed name is text, never HTML', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    guestAnswer(h);
    await ready(h.page);
    await h.page.evaluate(() => { window.__x = 0; });
    await fillGo(h.page, '<img src=x onerror="window.__x=1">Zed');
    await expect(h.page.locator('#gate')).toBeHidden();
    expect(await h.page.evaluate(() => window.__x)).toBe(0);
    expect(await h.page.locator('#greet img, #toast img, #lede-house img, #conc-title img').count()).toBe(0);
    expect(await h.page.evaluate(() => document.querySelectorAll('img[src="x"]').length)).toBe(0);
    await clean(h);
  });

  test('NG10 a code pasted in the box is a code: guide_code_v1 only, never the name call; two codes ask for one', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    h.mock.set('guide_code_v1', () => ({ json: { ok: true, state: 'active', token: TOK_NAME, first_name: 'Maria', checkin_date: addDays(TODAY, -1), checkout_date: addDays(TODAY, 2), nights: 3 } }));
    await ready(h.page);
    await fillGo(h.page, 'HM1234ABCD HM5678EFGH');
    await expect(h.page.locator('#gnerr')).toHaveText('That has more than one booking code. Paste just yours.');
    expect(h.mock.callsOf('guide_code_v1')).toEqual([]);
    await fillGo(h.page, 'my code HM1234ABCD thanks');
    await expect(h.page.locator('#gate')).toBeHidden();
    expect(h.mock.callsOf('guide_code_v1').map((c) => c.body.p_code)).toEqual(['HM1234ABCD']);
    expect(NAME_CALLS(h)).toEqual([]);
    expect(await ls(h.page, 'cg_pass')).toBeNull();
    await clean(h);
  });

  test('NG11 the code link still works: #HM… opens with no name page and no name call', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    h.mock.set('guide_code_v1', () => ({ json: { ok: true, state: 'active', token: TOK_NAME, first_name: 'Maria', checkin_date: addDays(TODAY, -1), checkout_date: addDays(TODAY, 2), nights: 3 } }));
    await h.page.goto(`http://127.0.0.1:${process.env.GUIDE_V9_PORT || 4391}/index.html#HM1234ABCD`);
    await expect(h.page.locator('#toast')).toHaveText('Welcome, Maria');
    await expect(h.page.locator('#gate')).toBeHidden();
    expect(NAME_CALLS(h)).toEqual([]);
    expect(h.mock.callsOf('guide_code_v1').length).toBe(1);
    await clean(h);
  });
});

test.describe('what the page does with each answer', () => {
  test('NG12 checking (g2): "Welcome, Maria" in a status region; the guide opens after four seconds when the server is silent', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    h.mock.set('guide_name_v1', () => 'hang');
    await ready(h.page);
    await fillGo(h.page, 'maria');
    await expect(h.page.getByRole('heading', { name: 'Welcome, Maria' })).toBeVisible();
    await expect(h.page.getByRole('status').filter({ hasText: 'Just a moment while we prepare your guide.' })).toBeVisible();
    await expect(h.page.locator('#gck-title')).toBeFocused();
    await h.page.clock.runFor(3500);
    await expect(h.page.locator('#gate')).toBeVisible();
    await h.page.clock.runFor(800);
    await expect(h.page.locator('#gate')).toBeHidden();
    expect(await ls(h.page, 'cg_pass')).toBeNull();
    expect(await ls(h.page, 'cg_pname')).toBe('maria');
    await expect(h.page.locator('#greet')).toContainText('Maria');
    await clean(h);
  });

  test('NG13 reduced motion: the ring is hidden, the sentence stays', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 760 }, reducedMotion: 'reduce', timezoneId: 'Asia/Manila' });
    const { installMocks } = await import('./helpers.mjs');
    const mock = await installMocks(context);
    mock.set('guide_name_v1', () => 'hang');
    const page = await context.newPage();
    await page.clock.install({ time: new Date('2026-11-25T12:00:00+08:00') });
    await page.goto(`http://127.0.0.1:${process.env.GUIDE_V9_PORT || 4391}/index.html`);
    await page.locator('#gn').fill('Maria');
    await page.locator('#g-name-go').click();
    await expect(page.locator('.gspin')).toBeHidden();
    await expect(page.locator('#gck-sub')).toBeVisible();
    await expect(page.locator('#gck-sub')).toHaveText('Just a moment while we prepare your guide.');
    await context.close();
  });

  for (const w of WIDTHS) {
    test(`NG14 no match (guest) at ${w}px: guide opens, waiting card in Wi-Fi, door and house phone, no dates, no number, nothing private asked`, async ({ browser }) => {
      const h = await newPage(browser, { width: w, gate: false });
      guestAnswer(h);
      await ready(h.page);
      await fillGo(h.page, 'Zed');
      await expect(h.page.locator('#gate')).toBeHidden();
      expect(await ls(h.page, 'cg_pass')).toBe(PASS);
      expect(await ls(h.page, 'cg_nstate')).toBe('wait');
      expect(await ls(h.page, 'ch_v2_token')).toBeNull();
      await expect(h.page.locator('#greet')).toContainText(', Zed');
      await expect(h.page.locator('#toast')).not.toHaveClass(/on/);
      await openSheet(h.page, 'wifi');
      const wifi = h.page.locator('#wifilock .waitc');
      await expect(wifi.locator('p').first()).toHaveText('Your Wi-Fi details');
      await expect(wifi.locator('p').nth(1)).toHaveText(WAIT_WIFI);
      const bw = await wifi.locator('.btn').evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().width)));
      expect(bw.length, 'host, Messenger, another name').toBe(3);
      expect(new Set(bw).size, 'the buttons share one width').toBe(1);
      expect(await h.page.locator('#wifinet .wfv').evaluate((e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight))), 'the network name stays on one line').toBe(1);
      await expect(wifi.getByRole('link', { name: 'Message your host' })).toHaveAttribute('href', 'https://www.airbnb.com/guest/messages');
      await expect(wifi.getByRole('button', { name: 'Try another name' })).toBeVisible();
      await closeSheets(h.page);
      await openSheet(h.page, 'arrive');
      const door = h.page.locator('#locklock .waitc');
      await expect(door.locator('p').first()).toHaveText('Your door guide');
      await expect(door.locator('p').nth(1)).toHaveText(WAIT_DOOR);
      await expect(h.page.locator('#locklock img')).toHaveCount(0); // no smart-lock picture before a token
      await closeSheets(h.page);
      await openSheet(h.page, 'concierge');
      const og = h.page.locator('[data-og-not]');
      await expect(og.first()).toBeVisible();
      await expect(h.page.locator('[data-og-has]').first()).toBeHidden();
      expect(await h.page.locator('#sh-concierge').innerText()).not.toContain('+639170000000'); // the mocked on-ground number is never served to a name that is only waiting
      expect(await h.page.locator('[data-og-phone]').first().textContent()).toBe('');
      await expect(h.page.locator('#sh-concierge')).toContainText('Our on-ground partner’s number will appear here as soon as we find your booking, from 3 days before you arrive.');
      for (const s of ['wifi', 'arrive', 'concierge']) expect(await h.page.locator(`#sh-${s}`).innerText(), s).not.toMatch(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b|\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/);
      expect(h.mock.callsOf('guide_secrets_v1')).toEqual([]);
      await clean(h);
    });
  }

  test('NG15 Try another name: the name page with the companion line; a new name replaces the old pass', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    guestAnswer(h);
    await ready(h.page);
    await fillGo(h.page, 'Zed');
    await openSheet(h.page, 'wifi');
    await h.page.getByRole('button', { name: 'Try another name' }).click();
    await expect(h.page.locator('#gate')).toBeVisible();
    await expect(h.page.locator('#gn-extra')).toHaveText('If a companion made the booking, their first name works too.');
    await expect(h.page.locator('#gn')).toBeFocused();
    h.mock.set('guide_name_v1', () => ({ json: nameStay() }));
    await fillGo(h.page, 'Maria');
    await expect(h.page.locator('#toast')).toHaveText('Welcome, Maria');
    expect(await ls(h.page, 'cg_pname')).toBe('Maria');
    expect(NAME_CALLS(h).map((c) => c.body.p_name)).toEqual(['Zed', 'Maria']);
    await clean(h);
  });

  test('NG16 slow_down is an answer from the server: the guide still opens, no pass, and the retry waits ten minutes', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    h.mock.set('guide_name_v1', () => ({ json: { ok: false, outcome: 'slow_down' } }));
    await ready(h.page);
    await fillGo(h.page, 'Zed');
    await expect(h.page.locator('#gate')).toBeHidden();
    expect(await ls(h.page, 'cg_pass')).toBeNull();
    expect(await ls(h.page, 'cg_pname')).toBe('Zed');
    await expect(h.page.locator('#wifilock')).toBeAttached();
    await h.page.clock.runFor(5 * 60_000);
    expect(NAME_CALLS(h).length, 'nothing for five minutes').toBe(1);
    await h.page.clock.runFor(6 * 60_000);
    await expect.poll(() => NAME_CALLS(h).length).toBe(2);
    await clean(h);
  });

  test('NG17 a missing function (404) or a network error never locks a guest out; the name is asked again and the card opens when the booking is found', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    h.mock.set('guide_name_v1', () => ({ status: 404, json: { message: 'not found' } }));
    await ready(h.page);
    await fillGo(h.page, 'maria');
    await expect(h.page.locator('#gate')).toBeHidden();
    await expect(h.page.locator('#book')).not.toHaveJSProperty('inert', true);
    await openSheet(h.page, 'wifi');
    await expect(h.page.locator('#wifilock .waitc p').nth(1)).toHaveText(WAIT_WIFI);
    h.mock.set('guide_name_v1', () => ({ json: nameStay() }));
    await h.page.clock.runFor(61_000);
    await expect(h.page.locator('#toast')).toHaveText('Your stay is ready, Maria');
    await expect(h.page.locator('#wifilock')).toContainText(WIFI.pass);
    expect(await ls(h.page, 'cg_pass')).toBe(PASS);
    await clean(h);
  });

  test('NG18 offline first open: the name is kept, the guide opens, the card says offline; back online asks and opens', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await ready(h.page);
    await h.context.setOffline(true);
    h.mock.set('guide_name_v1', () => 'abort'); // an offline phone: the request never reaches the network
    await fillGo(h.page, 'maria');
    await expect(h.page.locator('#gate')).toBeHidden();
    expect(await ls(h.page, 'cg_pname')).toBe('maria');
    expect(await ls(h.page, 'cg_pass')).toBeNull();
    await openSheet(h.page, 'wifi');
    await expect(h.page.locator('#wifilock .waitc p').nth(1)).toHaveText(WAIT_OFF);
    await h.context.setOffline(false);
    h.mock.set('guide_name_v1', () => ({ json: nameStay() }));
    await h.page.clock.runFor(21_000); // the 20 s floor after the first try stands (online never shortens it)
    await h.page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(h.page.locator('#toast')).toHaveText('Your stay is ready, Maria');
    await expect(h.page.locator('#wifilock')).toContainText(WIFI.pass);
    await clean(h);
  });

  test('NG19 blocked: page g7 with only the host link; a later reopen (guest) brings the guide back', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    h.mock.set('guide_name_v1', () => ({ json: { ok: true, state: 'blocked' } }));
    await ready(h.page);
    await fillGo(h.page, 'Zed');
    await expect(h.page.getByRole('heading', { name: 'We’re here to help' })).toBeVisible();
    await expect(h.page.locator('#g-blocked .gsub')).toHaveText('Please send your host a message, and we’ll gladly assist you.');
    await expect(h.page.locator('#g-blocked').getByRole('link', { name: 'Message your host' })).toHaveAttribute('href', 'https://www.airbnb.com/guest/messages');
    await expect(h.page.locator('#gn')).toBeHidden();
    await expect(h.page.locator('#g-admin-link')).toBeHidden();
    expect(await ls(h.page, 'cg_nstate')).toBe('blocked');
    await h.page.reload();
    await expect(h.page.getByRole('heading', { name: 'We’re here to help' })).toBeVisible(); // stays blocked on a reload
    expect(NAME_CALLS(h).length, 'one on open, no more inside the 20 s floor').toBe(2);
    h.mock.set('guide_name_v1', () => ({ json: { ok: true, state: 'guest', pass: PASS } })); // the block was lifted
    await h.page.clock.runFor(10 * 60_000 + 1000);
    await expect(h.page.locator('#gate')).toBeHidden();
    expect(await ls(h.page, 'cg_nstate')).toBe('wait');
    await clean(h);
  });

  test('NG20 the 24 hours are over (closed): page g6, empty box with focus, host link; a new name works', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, { cg_via: 'name', cg_pname: 'Zed', cg_pass: PASS, cg_nstate: 'wait', cg_nat: String(Date.now() - 86e6) });
    h.mock.set('guide_name_check_v1', () => ({ json: { ok: true, state: 'closed' } }));
    await ready(h.page);
    await expect(h.page.getByRole('heading', { name: 'Let’s try once more' })).toBeVisible();
    await expect(h.page.locator('#gn-sub')).toHaveText('We’re sorry, we couldn’t find that name yet. May we have the name on your booking?');
    await expect(h.page.locator('#gn')).toHaveValue('');
    await expect(h.page.locator('#gn')).toBeFocused();
    await expect(h.page.locator('#g-name-host')).toBeVisible();
    await expect(h.page.locator('#g-name-host')).toHaveAttribute('href', 'https://www.airbnb.com/guest/messages');
    await expect(h.page.locator('#g-admin-link')).toBeHidden();
    expect(await ls(h.page, 'cg_nstate')).toBe('closed');
    await h.page.reload();
    await expect(h.page.getByRole('heading', { name: 'Let’s try once more' })).toBeVisible(); // closed stays closed on reload
    expect(h.mock.callsOf('guide_name_check_v1').length, 'guide access: a closed phone asks once on each open (the first check came from the quiet clock, the reload asks once)').toBe(2);
    await fillGo(h.page, 'Maria');
    await expect(h.page.locator('#toast')).toHaveText('Welcome, Maria');
    await clean(h);
  });
});

test.describe('the quiet check', () => {
  const waiting = (extra = {}) => ({ cg_via: 'name', cg_pname: 'Zed', cg_pass: PASS, cg_nstate: 'wait', cg_nat: String(Date.now()), ...extra });

  test('NG21 a pending name asks on open, every 60 s for 30 minutes, then every 10 minutes (the same clock for every guest)', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, waiting({ cg_nat: String(new Date('2026-11-25T12:00:00+08:00').getTime()) }));
    await ready(h.page);
    await expect.poll(() => h.mock.callsOf('guide_name_check_v1').length).toBe(1);
    expect(h.mock.callsOf('guide_name_check_v1')[0].body).toEqual({ p_pass: PASS, p_need: true });
    await h.page.clock.runFor(30 * 60_000);
    const first = h.mock.callsOf('guide_name_check_v1').length;
    expect(first, 'one on open + one a minute for 30 minutes').toBe(1 + 30);
    await h.page.clock.runFor(30 * 60_000);
    expect(h.mock.callsOf('guide_name_check_v1').length - first, 'then one every 10 minutes').toBe(3);
    await clean(h);
  });

  test('NG22 Approve is picked up: the cards open by themselves and the stay is stored', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, waiting());
    await ready(h.page);
    await openSheet(h.page, 'wifi');
    await expect(h.page.locator('#wifilock .waitc')).toBeVisible();
    await closeSheets(h.page);
    h.mock.set('guide_name_check_v1', () => ({ json: { ok: true, state: 'active', token: TOK_NAME, first_name: 'Maria', checkin_date: addDays(TODAY, 0), checkout_date: addDays(TODAY, 3), checkin_time: '14:00', checkout_time: '12:00', nights: 3 } }));
    await h.page.clock.runFor(61_000);
    await expect(h.page.locator('#toast')).toHaveText('Your stay is ready, Maria');
    expect(JSON.parse(await ls(h.page, 'ch_v2_token'))).toBe(TOK_NAME);
    expect(await ls(h.page, 'cg_nstate')).toBe('ok');
    await openSheet(h.page, 'wifi');
    await expect(h.page.locator('#wifilock')).toContainText(WIFI.pass);
    await clean(h);
  });

  test('NG23 Block is picked up: a stay on the phone goes, the token and the cached Wi-Fi go, page g7', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, { ...stay({ ci: addDays(TODAY, -1), co: addDays(TODAY, 2), token: TOK_NAME }), ...waiting({ cg_nstate: 'ok' }) });
    await ready(h.page);
    await expect.poll(() => h.mock.callsOf('guide_name_check_v1').length).toBe(1);
    h.mock.set('guide_name_check_v1', () => ({ json: { ok: true, state: 'blocked' } }));
    await h.page.clock.runFor(10 * 60_000 + 1000);
    await expect(h.page.getByRole('heading', { name: 'We’re here to help' })).toBeVisible();
    expect(await ls(h.page, 'ch_v2_token')).toBeNull();
    expect(await ls(h.page, 'ch_v2_verified')).toBeNull();
    expect(await ls(h.page, 'cg_secrets')).toBeNull();
    await clean(h);
  });

  test('NG24 a cancelled or moved booking (guest after active) shows the waiting card, never could-not-load', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, { ...stay({ ci: addDays(TODAY, -1), co: addDays(TODAY, 2), token: TOK_NAME }), ...waiting({ cg_nstate: 'ok' }) });
    h.mock.set('guide_name_check_v1', () => ({ json: { ok: true, state: 'active', token: null, first_name: 'Maria', checkin_date: addDays(TODAY, -1), checkout_date: addDays(TODAY, 2), checkout_time: '12:00', nights: 3 } }));
    await ready(h.page);
    await expect.poll(() => h.mock.callsOf('guide_name_check_v1').length).toBe(1);
    expect(JSON.parse(await ls(h.page, 'ch_v2_token')), 'a null token keeps the live one').toBe(TOK_NAME);
    h.mock.set('guide_name_check_v1', () => ({ json: { ok: true, state: 'guest' } }));
    await h.page.clock.runFor(10 * 60_000 + 1000);
    await expect.poll(async () => ls(h.page, 'ch_v2_token')).toBeNull();
    await openSheet(h.page, 'wifi');
    await expect(h.page.locator('#wifilock .waitc p').nth(1)).toHaveText(WAIT_WIFI);
    await expect(h.page.locator('#wifilock')).not.toContainText("couldn't load");
    await expect(h.page.locator('#wifilock')).not.toContainText(WIFI.pass);
    await expect(h.page.locator('#greet')).toContainText(', Zed'); // back to the typed name
    await clean(h);
  });

  test('NG25 the held pass is checked when the tab comes back and when the phone is back online, never twice within 20 seconds', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, waiting());
    await ready(h.page);
    await expect.poll(() => h.mock.callsOf('guide_name_check_v1').length).toBe(1);
    const back = () => h.page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await back();
    await h.page.clock.runFor(1000);
    expect(h.mock.callsOf('guide_name_check_v1').length, 'inside the 20 s floor').toBe(1);
    await h.page.clock.runFor(25_000);
    await back();
    await expect.poll(() => h.mock.callsOf('guide_name_check_v1').length).toBe(2);
    await h.page.clock.runFor(21_000); // past the 20 s floor, so the phone coming back online is allowed to ask
    await h.page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect.poll(() => h.mock.callsOf('guide_name_check_v1').length).toBe(3);
    await clean(h);
  });

  test('NG26 a late answer never takes over: sign-out while a check is out drops its answer', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, waiting());
    let release;
    const gate = new Promise((r) => { release = r; });
    h.mock.set('guide_name_check_v1', async () => { await gate; return { json: { ok: true, state: 'active', token: TOK_NAME, first_name: 'Maria', checkin_date: TODAY, checkout_date: addDays(TODAY, 2), nights: 2 } }; });
    await ready(h.page);
    await expect.poll(() => h.mock.callsOf('guide_name_check_v1').length).toBe(1);
    await openSheet(h.page, 'prefs').catch(() => {});
    await h.page.evaluate(() => document.querySelector('#signout').click());
    await expect(h.page.locator('#gate')).toBeVisible();
    release();
    await h.page.clock.runFor(2000);
    await expect(h.page.locator('#gate')).toBeVisible(); // the name page is still up
    expect(await ls(h.page, 'ch_v2_token')).toBeNull();
    expect(await ls(h.page, 'cg_pass')).toBeNull();
    await clean(h);
  });
});

test.describe('who never sees the name page', () => {
  test('NG27 a stay on the phone (code or date, signed in before this change) opens straight away and the name functions are never called', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, stay({ ci: TODAY, co: addDays(TODAY, 2), token: TOK_NAME }));
    await ready(h.page);
    await expect(h.page.locator('#gate')).toBeHidden();
    await h.page.clock.runFor(2000);
    expect(NAME_CALLS(h)).toEqual([]);
    expect(h.mock.callsOf('guide_name_check_v1')).toEqual([]);
    await openSheet(h.page, 'wifi');
    await expect(h.page.locator('#wifilock')).toContainText(WIFI.pass);
    await clean(h);
  });

  test('NG28 a phone on yesterday\'s 24-hour guest pass keeps it until it lapses', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, { cg_guest_until: String(new Date('2026-11-25T12:00:00+08:00').getTime() + 3600e3), cg_guest_name: 'Pia' });
    await ready(h.page);
    await expect(h.page.locator('#gate')).toBeHidden();
    await expect(h.page.locator('#greet')).toContainText(', Pia');
    expect(NAME_CALLS(h)).toEqual([]);
    await clean(h);
  });

  test('NG29 staff: Staff · Admin opens the code step and the staff way in is unchanged', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await ready(h.page);
    await h.page.getByRole('button', { name: 'Staff · Admin' }).click();
    await expect(h.page.getByRole('heading', { name: 'Staff access' })).toBeVisible();
    await h.page.locator('#gpw').fill('4242');
    await h.page.getByRole('button', { name: 'Continue', exact: true }).click();
    await h.page.getByRole('button', { name: 'Lloyd' }).click();
    await expect(h.page.locator('#gate')).toBeHidden();
    expect(NAME_CALLS(h)).toEqual([]);
    await h.page.clock.runFor(2000);
    await openSheet(h.page, 'wifi');
    await expect(h.page.locator('#wifilock')).toContainText(WIFI.pass);
    await clean(h);
  });

  test('NG30 Sign out of this guide returns to the name page and forgets the name and the pass', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await ready(h.page);
    await fillGo(h.page, 'maria');
    await expect(h.page.locator('#gate')).toBeHidden();
    await h.page.evaluate(() => document.querySelector('#signout').click());
    await expect(h.page.getByRole('heading', { name: 'Welcome to Your Sanctuary' })).toBeVisible();
    for (const k of ['cg_pass', 'cg_pname', 'cg_via', 'cg_nstate', 'cg_nat', 'ch_v2_token']) expect(await ls(h.page, k), k).toBeNull();
    await clean(h);
  });
});

test.describe('the keyboard', () => {
  test('NG31 375x667: the whole first page fits without scrolling, no sideways scroll', async ({ browser }) => {
    const h = await newPage(browser, { width: 375, height: 667, gate: false });
    await ready(h.page);
    const m = await h.page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, below: [...document.querySelectorAll('#g-name button, #g-name input')].filter((e) => e.offsetParent && e.getBoundingClientRect().bottom > innerHeight).map((e) => e.id || e.textContent) }));
    expect(m.over).toBeLessThanOrEqual(0);
    expect(m.below).toEqual([]);
    await clean(h);
  });

  test('NG32 with the keyboard taking the screen (375x420): the photo is 96 px, the label, box, note and button are all reachable above the keyboard', async ({ browser }) => {
    const h = await newPage(browser, { width: 375, height: 667, gate: false });
    await ready(h.page);
    await h.page.setViewportSize({ width: 375, height: 420 });
    await h.page.locator('#gn').focus();
    await expect.poll(() => h.page.locator('.ghero').evaluate((e) => Math.round(e.getBoundingClientRect().height))).toBe(96);
    await expect.poll(async () => h.page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      return r('#g-name-go').bottom <= innerHeight && r('#g-name label').top >= 0 && r('#gn-note').top >= 0;
    })).toBe(true);
    expect(await h.page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await clean(h);
  });
});
