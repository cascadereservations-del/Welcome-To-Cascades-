import { test, expect } from '@playwright/test';
import { NOW_MS, TODAY, WIFI, TOK_NAME, PASS, newPage, ready, seed, stay, ls, addDays } from './helpers.mjs';

/* D-471 lane B, fix round 1 (audit B r1, findings F1 to F13). One test or more per finding. Every server call is mocked (helpers.mjs); invented names only. */
const clean = async (h) => { await h.context.close(); };
const CHECK = (h) => h.mock.callsOf('guide_name_check_v1');
const PASS2 = 'b2'.repeat(32);
const waiting = (extra = {}) => ({ cg_via: 'name', cg_pname: 'Zed', cg_pass: PASS, cg_nstate: 'wait', cg_nat: String(Date.now()), ...extra });
const okStay = (extra = {}) => ({ ...stay({ ci: addDays(TODAY, -1), co: addDays(TODAY, 2), token: TOK_NAME }), ...waiting({ cg_nstate: 'ok' }), ...extra });
const activeAnswer = (o = {}) => ({ json: { ok: true, state: 'active', token: TOK_NAME, first_name: 'Maria', checkin_date: addDays(TODAY, -1), checkout_date: addDays(TODAY, 2), checkin_time: '14:00', checkout_time: '12:00', nights: 3, ...o } });
const MIN = 60_000;
const openSheet = async (page, n) => { await page.evaluate((k) => document.querySelector(`[data-open="${k}"]`).click(), n); await expect(page.locator(`#sh-${n}.on`)).toHaveCount(1); };
/** A mock answer that waits until released. */
const held = () => { let release; const p = new Promise((r) => { release = r; }); return { p, release }; };

test.describe('F1 the stay token comes back (A7.2, p_need)', () => {
  test('R1-1 a phone that holds a pass but no stay token asks with p_need and is signed in by the answer', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, waiting());
    h.mock.set('guide_name_check_v1', (b) => (b.p_need === true ? activeAnswer() : activeAnswer({ token: null })));
    await ready(h.page);
    await expect.poll(() => CHECK(h).length).toBe(1);
    expect(CHECK(h)[0].body).toEqual({ p_pass: PASS, p_need: true });
    await expect(h.page.locator('#toast')).toHaveText('Your stay is ready, Maria');
    expect(JSON.parse(await ls(h.page, 'ch_v2_token'))).toBe(TOK_NAME);
    expect(await ls(h.page, 'cg_nstate')).toBe('ok');
    await clean(h);
  });

  test('R1-2 a phone that holds a stay token never asks for a new one (p_need false) and never loses it to a null token, slow_down or a network error', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, okStay());
    const answers = [activeAnswer({ token: null }), { json: { ok: false, outcome: 'slow_down' } }, 'abort', { json: { ok: true, state: 'active', token: null } }];
    let n = 0;
    h.mock.set('guide_name_check_v1', () => answers[Math.min(n++, answers.length - 1)]);
    await ready(h.page);
    await expect.poll(() => CHECK(h).length).toBe(1);
    for (let i = 0; i < 3; i++) { await h.page.clock.runFor(10 * MIN + 1000); }
    expect(CHECK(h).length).toBeGreaterThanOrEqual(3);
    expect(CHECK(h).every((c) => c.body.p_need === false)).toBe(true);
    expect(JSON.parse(await ls(h.page, 'ch_v2_token'))).toBe(TOK_NAME);
    expect(await ls(h.page, 'cg_nstate')).toBe('ok');
    await clean(h);
  });

  test('R1-3 p_need is sent at most once in 10 minutes, so a held session or a broken network never burns the 6 a day', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, waiting());
    h.mock.set('guide_name_check_v1', () => activeAnswer({ token: null })); // the session is held elsewhere: never a token
    await ready(h.page);
    await expect.poll(() => CHECK(h).length).toBe(1);
    await h.page.clock.runFor(9 * MIN);
    expect(CHECK(h).length).toBeGreaterThan(5);
    expect(CHECK(h).filter((c) => c.body.p_need === true), 'one in the first nine minutes').toHaveLength(1);
    await h.page.clock.runFor(2 * MIN);
    expect(CHECK(h).filter((c) => c.body.p_need === true), 'a second one after ten').toHaveLength(2);
    await clean(h);
  });

  test('R1-4 after guide_secrets_v1 refuses the token the phone holds, it asks for a new one (p_need) once the 20 s floor allows', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, okStay({ ch_v2_token: JSON.stringify('tok-old') }));
    h.mock.set('guide_secrets_v1', (b) => (b.p_token === TOK_NAME ? { json: { ok: true, kind: 'guest', wifi_ssid: WIFI.ssid, wifi_password: WIFI.pass, onground_name: 'Demo host', onground_phone: '+639170000000' } } : { json: { ok: false } }));
    h.mock.set('guide_name_check_v1', (b) => (b.p_need === true ? activeAnswer() : activeAnswer({ token: null })));
    await ready(h.page);
    await expect.poll(() => CHECK(h).length).toBe(1);
    expect(CHECK(h)[0].body.p_need).toBe(false);
    await openSheet(h.page, 'wifi'); // the sheet asks for the Wi-Fi details with the old token: refused
    await h.page.clock.runFor(25_000);
    await expect.poll(() => CHECK(h).length).toBe(2);
    expect(CHECK(h)[1].body).toEqual({ p_pass: PASS, p_need: true });
    await expect.poll(async () => JSON.parse(await ls(h.page, 'ch_v2_token'))).toBe(TOK_NAME);
    await clean(h);
  });
});

test.describe('F2 Try another name has a way back', () => {
  test('R1-5 Back shows when a pass exists, is 44 px, returns to the sheet it came from and changes nothing', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, waiting());
    await ready(h.page);
    await openSheet(h.page, 'wifi');
    const before = await h.page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => k !== 'cg_nneed').sort()));
    await h.page.getByRole('button', { name: 'Try another name' }).click();
    await expect(h.page.locator('#gate')).toBeVisible();
    const back = h.page.locator('#g-name-back');
    await expect(back).toBeVisible();
    await expect(back).toHaveText('← Back');
    expect((await back.boundingBox()).height).toBeGreaterThanOrEqual(43.99);
    await back.click();
    await expect(h.page.locator('#gate')).toBeHidden();
    await expect(h.page.locator('#sh-wifi.on')).toHaveCount(1);
    expect(await h.page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => k !== 'cg_nneed').sort()))).toBe(before);
    await clean(h);
  });

  test('R1-6 Back shows for a stay with no token (lock card), and never on a first visit or on the closed page', async ({ browser }) => {
    {
      const h = await newPage(browser, { gate: false });
      await ready(h.page);
      await expect(h.page.locator('#gate')).toBeVisible();
      await expect(h.page.locator('#g-name-back')).toBeHidden();
      await clean(h);
    }
    {
      const h = await newPage(browser, { gate: false });
      await seed(h.context, stay({ ci: addDays(TODAY, -1), co: addDays(TODAY, 2) }));
      await ready(h.page);
      await h.page.evaluate(() => document.querySelector('#wifilock .locked [data-open="verify"]').click());
      await expect(h.page.locator('#gate')).toBeVisible();
      await expect(h.page.locator('#g-name-back')).toBeVisible();
      await h.page.locator('#g-name-back').click();
      await expect(h.page.locator('#gate')).toBeHidden();
      await clean(h);
    }
    {
      const h = await newPage(browser, { gate: false });
      await seed(h.context, waiting({ cg_nstate: 'closed' }));
      await ready(h.page);
      await expect(h.page.getByRole('heading', { name: 'Let’s try once more' })).toBeVisible();
      await expect(h.page.locator('#g-name-back')).toBeHidden();
      await clean(h);
    }
  });
});

test.describe('F3 the clock never stops', () => {
  test('R1-7 a check that fires while the guest is in a box asks again later, so the chain goes on after Back', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, waiting());
    await ready(h.page);
    await expect.poll(() => CHECK(h).length).toBe(1);
    await openSheet(h.page, 'wifi');
    await h.page.getByRole('button', { name: 'Try another name' }).click();
    await expect(h.page.locator('#gate')).toBeVisible();
    await h.page.clock.runFor(3 * MIN);
    expect(CHECK(h).length, 'nothing asked under a box in use').toBe(1);
    await h.page.locator('#g-name-back').click();
    await expect(h.page.locator('#gate')).toBeHidden();
    await h.page.clock.runFor(3 * MIN);
    expect(CHECK(h).length, 'the clock went on').toBeGreaterThan(1);
    await clean(h);
  });
});

test.describe('F4 the guide behind the gate stays inert', () => {
  test('R1-8 Escape on the name page leaves the guide and the dock inert; Tab never reaches them', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await ready(h.page);
    await expect(h.page.locator('#gate')).toBeVisible();
    await h.page.keyboard.press('Escape');
    expect(await h.page.evaluate(() => [document.getElementById('book').inert, document.querySelector('.dock').inert])).toEqual([true, true]);
    for (let i = 0; i < 8; i++) {
      await h.page.keyboard.press('Tab');
      expect(await h.page.evaluate(() => !document.activeElement.closest('#book,.dock'))).toBe(true);
    }
    await clean(h);
  });

  test('R1-9 Escape on "Try another name" and on the code box keeps the guide inert; Escape on a sheet still frees it', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, waiting());
    await ready(h.page);
    await openSheet(h.page, 'wifi');
    await h.page.keyboard.press('Escape');
    expect(await h.page.evaluate(() => document.getElementById('book').inert)).toBe(false);
    await openSheet(h.page, 'wifi');
    await h.page.getByRole('button', { name: 'Try another name' }).click();
    await expect(h.page.locator('#gate')).toBeVisible();
    await h.page.keyboard.press('Escape');
    expect(await h.page.evaluate(() => [document.getElementById('book').inert, document.querySelector('.dock').inert])).toEqual([true, true]);
    await h.page.locator('#g-name-back').click();
    await expect(h.page.locator('#gate')).toBeHidden();
    await expect(h.page.locator('#sh-wifi.on')).toHaveCount(1); // back on the sheet it came from
    await clean(h);
  });
});

test.describe('F5 the gate from first paint', () => {
  /* The page is read as it is parsed: a probe script after <main id="book"> and one after the opening of the name step note what the browser would paint at that point. */
  const probed = async (h) => {
    await h.page.route('**/index.html', async (route) => {
      const r = await route.fetch();
      let b = await r.text();
      const a = '<main class="book" id="book" aria-label="Guest guide chapters">';
      const c = '<div class="gstep" id="g-name" hidden>';
      if (!b.includes(a) || !b.includes(c)) throw new Error('markers moved');
      b = b.replace(a, a + '<script>window.__p={cls:document.documentElement.className,book:getComputedStyle(document.getElementById("book")).visibility,bodyBg:getComputedStyle(document.body).backgroundColor}</script>');
      b = b.replace(c, c + '<script>__p.gate=getComputedStyle(document.getElementById("gate")).display;__p.step=getComputedStyle(document.getElementById("g-name")).display</script>');
      await route.fulfill({ response: r, body: b });
    });
    await ready(h.page);
    return h.page.evaluate(() => window.__p);
  };

  test('R1-10 a first-time visitor: the cover is not painted ahead of the gate; the gate is there as soon as it is parsed; afterwards the guide is behind it', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    const p = await probed(h);
    expect(p.cls).toBe('gp');
    expect(p.book, 'the guide is not painted before the gate').toBe('hidden');
    expect(p.gate, 'the gate shows from parse').toBe('flex');
    expect(p.step).toBe('block');
    expect(p.bodyBg).toBe('rgb(28, 16, 6)');
    await expect(h.page.locator('#gate')).toBeVisible();
    expect(await h.page.evaluate(() => document.documentElement.classList.contains('gp'))).toBe(false);
    expect(await h.page.evaluate(() => getComputedStyle(document.getElementById('book')).visibility)).toBe('visible');
    await clean(h);
  });

  test('R1-11 a returning signed-in guest never sees the gate flash: no marker, the guide paints, the gate stays hidden', async ({ browser }) => {
    for (const seedWith of [okStay(), stay({ ci: addDays(TODAY, -1), co: addDays(TODAY, 2), token: TOK_NAME }), waiting()]) {
      const h = await newPage(browser, { gate: false });
      await seed(h.context, seedWith);
      const p = await probed(h);
      expect(p.cls).toBe('');
      expect(p.book).toBe('visible');
      expect(p.gate).toBe('none');
      await expect(h.page.locator('#gate')).toBeHidden();
      await clean(h);
    }
  });

  test('R1-12 the head script is small and the marker has a pure-CSS fail-safe (the guide shows after 6 s even if no script runs)', async () => {
    const fs = await import('node:fs');
    const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const m = html.match(/<script>\/\* first-time visitor[\s\S]*?<\/script>/);
    expect(m).not.toBeNull();
    expect(m[0].length).toBeLessThan(520);
    expect(html).toMatch(/html\.gp #book,html\.gp \.dock\{visibility:hidden;animation:gpfs 0s 6s forwards!important\}/);
  });
});

test.describe('F6 a late answer never takes over a box in use', () => {
  const intoStaffBox = async (page) => {
    await openSheet(page, 'wifi');
    await page.getByRole('button', { name: 'Try another name' }).click();
    await page.locator('#g-admin-link').click();
    await expect(page.locator('#g-adminpw')).toBeVisible();
  };
  test('R1-13 a block that arrives while the staff code is open: the stay goes at once, the staff step stays, the blocked page shows on Back', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, waiting());
    const g = held();
    h.mock.set('guide_name_check_v1', async () => { await g.p; return { json: { ok: true, state: 'blocked' } }; });
    await ready(h.page);
    await expect.poll(() => CHECK(h).length).toBe(1);
    await intoStaffBox(h.page);
    g.release();
    await expect.poll(async () => ls(h.page, 'cg_nstate')).toBe('blocked');
    expect(await ls(h.page, 'ch_v2_token'), 'nothing is kept').toBeNull();
    await expect(h.page.locator('#g-adminpw')).toBeVisible();
    await expect(h.page.locator('#g-blocked')).toBeHidden();
    await h.page.locator('#g-pw-back').click();
    await expect(h.page.getByRole('heading', { name: 'We’re here to help' })).toBeVisible();
    await clean(h);
  });

  test('R1-14 an approval that arrives while the guest is in a box: the stay is stored, the box is not replaced', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, waiting());
    const g = held();
    h.mock.set('guide_name_check_v1', async () => { await g.p; return activeAnswer(); });
    await ready(h.page);
    await expect.poll(() => CHECK(h).length).toBe(1);
    await intoStaffBox(h.page);
    g.release();
    await expect.poll(async () => ls(h.page, 'cg_nstate')).toBe('ok');
    expect(JSON.parse(await ls(h.page, 'ch_v2_token'))).toBe(TOK_NAME);
    await expect(h.page.locator('#g-adminpw')).toBeVisible();
    await expect(h.page.locator('#gate')).toBeVisible();
    await clean(h);
  });
});

test.describe('F7 blocked or closed come before an old 24 h pass', () => {
  test('R1-15 a phone with an old 24 h guest pass and a blocked name shows the blocked page; closed shows the retry page', async ({ browser }) => {
    for (const [state, heading] of [['blocked', 'We’re here to help'], ['closed', 'Let’s try once more']]) {
      const h = await newPage(browser, { gate: false });
      if (state === 'blocked') h.mock.set('guide_name_check_v1', () => ({ json: { ok: true, state: 'blocked' } }));
      await seed(h.context, { ...waiting({ cg_nstate: state }), cg_guest_until: String(NOW_MS + 36e5 * 20), cg_guest_name: 'Pat' });
      await ready(h.page);
      await expect(h.page.getByRole('heading', { name: heading })).toBeVisible();
      await clean(h);
    }
  });
});

test.describe('F8 two tabs', () => {
  test('R1-16 an answer for an old pass is dropped when another tab stored a newer name and pass while the call was out', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, waiting());
    const g = held();
    h.mock.set('guide_name_check_v1', async () => { await g.p; return activeAnswer(); });
    await ready(h.page);
    await expect.poll(() => CHECK(h).length).toBe(1);
    await h.page.evaluate((p2) => { localStorage.setItem('cg_pass', p2); localStorage.setItem('cg_pname', 'Lena'); }, PASS2); // what the other tab wrote
    g.release();
    await h.page.clock.runFor(2000);
    expect(await ls(h.page, 'ch_v2_token')).toBeNull();
    expect(await ls(h.page, 'cg_nstate')).toBe('wait');
    expect(await ls(h.page, 'cg_pass')).toBe(PASS2);
    await clean(h);
  });
});

test.describe('F9 online never shortens a wait', () => {
  test('R1-17 coming online inside the 20 s floor, or inside a slow_down wait, asks nothing', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, waiting());
    let n = 0;
    h.mock.set('guide_name_check_v1', () => (n++ === 0 ? { json: { ok: false, outcome: 'slow_down' } } : { json: { ok: true, state: 'guest' } }));
    await ready(h.page);
    await expect.poll(() => CHECK(h).length).toBe(1);
    const online = () => h.page.evaluate(() => window.dispatchEvent(new Event('online')));
    await online();
    await h.page.clock.runFor(1000);
    expect(CHECK(h).length, 'inside the 20 s floor').toBe(1);
    await h.page.clock.runFor(60_000);
    await online();
    await h.page.clock.runFor(1000);
    await h.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await h.page.clock.runFor(1000);
    expect(CHECK(h).length, 'inside the 10 minute slow_down wait').toBe(1);
    await h.page.clock.runFor(10 * MIN);
    await expect.poll(() => CHECK(h).length).toBeGreaterThan(1);
    await clean(h);
  });
});

test.describe('F10 nothing private stays in the page after a block', () => {
  test('R1-18 the house phone number is gone from the page (not only hidden) once the name is blocked', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, okStay());
    h.mock.set('guide_name_check_v1', () => activeAnswer({ token: null }));
    await ready(h.page);
    await openSheet(h.page, 'wifi');
    await expect.poll(() => h.page.evaluate(() => [...document.querySelectorAll('[data-og-phone]')].map((e) => e.textContent).join('|'))).toContain('+63 917 000 0000');
    h.mock.set('guide_name_check_v1', () => ({ json: { ok: true, state: 'blocked' } }));
    await h.page.clock.runFor(10 * MIN + 1000);
    await expect(h.page.getByRole('heading', { name: 'We’re here to help' })).toBeVisible();
    const left = await h.page.evaluate(() => ({ phones: [...document.querySelectorAll('[data-og-phone]')].map((e) => e.textContent).join(''), hrefs: [...document.querySelectorAll('[data-og-tel]')].filter((e) => e.getAttribute('href')).length, text: document.documentElement.textContent.includes('917 000 0000') || document.documentElement.innerHTML.includes('639170000000') }));
    expect(left).toEqual({ phones: '', hrefs: 0, text: false });
    await clean(h);
  });
});

test.describe('F11 and F12 version and words', () => {
  test('R1-19 the title says v9.3, the same as the events version', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await ready(h.page);
    expect(await h.page.title()).toBe('Cascade Guest Guide v9.3');
    const fs = await import('node:fs');
    expect(fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')).toContain("GVER='9.3'");
    await clean(h);
  });

  test('R1-20 the door card says "It’s also" (one thing), the Wi-Fi card "They’re also" (two)', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, waiting());
    await ready(h.page);
    await openSheet(h.page, 'wifi');
    await expect(h.page.locator('#wifilock .waitc p').nth(1)).toContainText('If you booked on Airbnb, they’re also in your check-in message there.');
    await h.page.keyboard.press('Escape');
    await openSheet(h.page, 'arrive');
    await expect(h.page.locator('#locklock .waitc p').nth(1)).toContainText('Your door guide will appear here as soon as we do, from 3 days before you arrive. If you booked on Airbnb, it’s also in your check-in message there.');
    await clean(h);
  });
});

test.describe('F13 the quiet retry never keeps an older stay when no booking is found', () => {
  test('R1-21 no pass on the phone, an older name stay, the retry says guest: the stay and token go; slow_down keeps them', async ({ browser }) => {
    const base = okStay();
    delete base.cg_pass;
    base.cg_nstay = '1';
    {
      const h = await newPage(browser, { gate: false });
      await seed(h.context, base);
      h.mock.set('guide_name_v1', () => ({ json: { ok: false, outcome: 'slow_down' } }));
      await ready(h.page);
      await expect.poll(() => h.mock.callsOf('guide_name_v1').length).toBe(1);
      await h.page.clock.runFor(2000);
      expect(JSON.parse(await ls(h.page, 'ch_v2_token')), 'slow_down keeps the stay').toBe(TOK_NAME);
      await clean(h);
    }
    {
      const h = await newPage(browser, { gate: false });
      await seed(h.context, base);
      h.mock.set('guide_name_v1', () => ({ json: { ok: true, state: 'guest', pass: PASS } }));
      await ready(h.page);
      await expect.poll(() => h.mock.callsOf('guide_name_v1').length).toBe(1);
      await expect.poll(async () => ls(h.page, 'ch_v2_token')).toBeNull();
      expect(await ls(h.page, 'ch_v2_verified')).toBeNull();
      expect(await ls(h.page, 'cg_nstate')).toBe('wait');
      await clean(h);
    }
  });
});

test.describe('re-check r2', () => {
  for (const motion of ['no-preference', 'reduce']) test(`R2-1 the main script never runs (${motion}): after 6 s the gate stops covering the guide`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion });
    const fs = await import('node:fs');
    const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const body = html.replace(/<script>(?=[^]*const sget=)(?![^]*<script>[^]*const sget=)/, '<script>throw new Error("x");');
    expect(body).not.toBe(html);
    await page.route('**/index.html', (r) => r.fulfill({ contentType: 'text/html', body }));
    await page.route(/supabase|googleapis|gstatic/, (r) => r.abort());
    await page.goto('/index.html');
    await expect(page.locator('#g-name')).toBeVisible();
    await page.waitForTimeout(7000);
    expect(await page.evaluate(() => ({ gate: getComputedStyle(document.querySelector('#gate')).visibility, book: getComputedStyle(document.querySelector('#book')).visibility, over: !!document.elementFromPoint(150, 300).closest('#gate') }))).toEqual({ gate: 'hidden', book: 'visible', over: false });
  });
  test('R2-2 a name typed before the script runs is kept', async ({ page }) => {
    const fs = await import('node:fs');
    const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const i = html.lastIndexOf('<script>');
    let go;
    await page.route(/supabase|googleapis|gstatic/, (r) => r.abort());
    await page.route('**/slow.js', async (r) => { await new Promise((x) => { go = x; }); await r.fulfill({ contentType: 'text/javascript', body: '' }); });
    await page.route('**/index.html', (r) => r.fulfill({ contentType: 'text/html', body: html.slice(0, i) + '<script src="slow.js"></script>' + html.slice(i) }));
    await page.goto('/index.html', { waitUntil: 'commit' });
    await page.locator('#gn').fill('Maria');
    await expect.poll(() => !!go).toBe(true);
    go();
    await expect(page.locator('#book')).toHaveAttribute('inert', '');
    await expect(page.locator('#gn')).toHaveValue('Maria');
  });
  test('R2-3 a date stay survives a name whose first call failed and whose retry says guest', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    await seed(h.context, { ...stay({ ci: addDays(TODAY, -1), co: addDays(TODAY, 2) }), ...waiting(), cg_pass: '' });
    h.mock.set('guide_name_v1', () => ({ json: { ok: true, state: 'guest', pass: PASS } }));
    h.mock.set('guide_name_check_v1', () => ({ json: { ok: true, state: 'guest' } }));
    await ready(h.page);
    await expect.poll(() => h.mock.callsOf('guide_name_v1').length).toBe(1);
    await h.page.clock.runFor(2000);
    expect(await ls(h.page, 'ch_v2_verified')).not.toBeNull();
    expect(await ls(h.page, 'ch_v2_checkinDate')).not.toBeNull();
    await clean(h);
  });
  test('R3-2 R3-3 a name sign-in notes that the stay came from a name; sign-out clears the note and the box', async ({ browser }) => {
    const h = await newPage(browser, { gate: false });
    h.mock.set('guide_name_v1', () => activeAnswer({ pass: PASS }));
    await ready(h.page);
    await h.page.locator('#gn').fill('Maria');
    await h.page.locator('#g-name-go').click();
    await expect.poll(() => ls(h.page, 'cg_nstay')).toBe('1');
    await h.page.evaluate(() => { document.querySelector('#gn').value = 'Maria'; document.querySelector('#signout').click(); });
    expect(await ls(h.page, 'cg_nstay')).toBeNull();
    await expect(h.page.locator('#gn')).toHaveValue('');
    await clean(h);
  });
});
