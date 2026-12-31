import { test, expect } from '@playwright/test';
import { newPage, seed, stay, ready, addDays, TODAY, TOK_GUEST, WIFI } from './helpers.mjs';

/* v9.4 (31 Dec 2026): the approved mockup. One test for each behaviour that changed. */
const openSheet = async (page, n) => { await page.evaluate((x) => { const b = document.createElement('button'); b.dataset.open = x; document.body.append(b); b.click(); b.remove(); }, n); await expect(page.locator('#sh-' + n)).toHaveClass(/on/); };
const go = async (page, id) => { await page.evaluate((x) => document.getElementById(x).scrollIntoView({ behavior: 'instant', inline: 'start' }), id); await expect(page.locator('#' + id)).toHaveClass(/cur/); };
const open = async (browser, { ci = 0, co = 2, signed = true, ...o } = {}) => {
  const h = await newPage(browser, o);
  const S = { ci: addDays(TODAY, ci), co: addDays(TODAY, co) };
  h.mock.set('verify_booking', () => ({ json: { found: true, checkin_date: S.ci, checkout_date: S.co, checkout_time: '12:00' } }));
  if (signed) await seed(h.context, stay({ name: 'Maria', ...S, token: TOK_GUEST }));
  await ready(h.page);
  return h;
};

for (const [width, height] of [[320, 568], [360, 740], [390, 664], [390, 844], [768, 1024], [1280, 800]]) test(`V1 opening at ${width}x${height}: Settle in is text with no box, 44 px to tap, never sideways, and it opens Settle in`, async ({ browser }) => {
  const h = await open(browser, { width, height });
  const c = await h.page.locator('#cue').evaluate((e) => { const s = getComputedStyle(e); return { bg: s.backgroundColor, h: e.offsetHeight, side: document.documentElement.scrollWidth > innerWidth }; });
  expect(c).toMatchObject({ bg: 'rgba(0, 0, 0, 0)', side: false }); expect(c.h).toBeGreaterThanOrEqual(44);
  await h.page.locator('#cue').click();
  await expect(h.page.locator('#settle')).toHaveClass(/cur/);
  await h.context.close();
});

test('V2 on a normal phone the whole letter and Settle in sit above the menu bar', async ({ browser }) => {
  const h = await open(browser, { width: 390, height: 844 });
  const r = await h.page.evaluate(() => { const q = document.createRange(); q.selectNodeContents(document.querySelector('#cue')); return { cue: q.getBoundingClientRect().bottom, team: document.querySelector('.letter .team').getBoundingClientRect().bottom, bar: document.querySelector('.dots').getBoundingClientRect().top }; });
  expect(r.team).toBeLessThan(r.cue); expect(r.cue).toBeLessThan(r.bar);
  await h.context.close();
});

test('V3 Settle in: the first tile says Arriving now? on the arrival day only', async ({ browser }) => {
  for (const [ci, co, text, hot] of [[0, 2, 'Arriving now?', true], [-1, 2, 'Getting here', false], [3, 5, 'Getting here', true]]) {
    const h = await open(browser, { ci, co });
    await expect(h.page.locator('#qarrive')).toHaveText(text);
    expect(await h.page.locator('#qarrive').evaluate((e) => e.classList.contains('hot'))).toBe(hot);
    await expect(h.page.locator('.wq > button')).toHaveCount(6);
    await h.context.close();
  }
});

test('V4 arriving sheet: the password shows for a signed-in stay only, and the keypad pictures are folded', async ({ browser }) => {
  const h = await open(browser, {});
  await openSheet(h.page, 'arrive');
  await expect(h.page.locator('#wifiarr')).toContainText(WIFI.pass);
  await expect(h.page.locator('#locklock img')).toHaveCount(1);
  expect(await h.page.locator('#lockfold').evaluate((e) => e.open)).toBe(false);
  await h.context.close();
  const v = await newPage(browser, {}); await seed(v.context, { cg_guest_until: String(Date.now() + 9e9), cg_guest_name: 'Pia' }); await ready(v.page);
  await openSheet(v.page, 'arrive');
  await expect(v.page.locator('#wifiarr')).not.toContainText(WIFI.pass);
  await expect(v.page.locator('#locklock .locked')).toBeVisible(); // the way back in is never hidden in a fold
  await v.context.close();
});

test('V5 the house: how-to notes come last and closed; Message us opens the right topic', async ({ browser }) => {
  const h = await open(browser, { ci: -1 });
  await go(h.page, 'house');
  expect(await h.page.evaluate(() => [...document.querySelectorAll('#house > .band')].map((e) => e.id))).toEqual(['house-amenities', 'house-rules', 'house-earth', 'house-security', 'house-how', 'house-emergency']);
  const folds = h.page.locator('#house-how details');
  await expect(folds).toHaveCount(6);
  expect(await folds.evaluateAll((l) => l.filter((e) => e.open).length)).toBe(0);
  await folds.nth(5).locator('summary').click();
  await expect(h.page.locator('#runtime tr')).toHaveCount(6);
  await folds.nth(5).locator('[data-ht]').click();
  await expect(h.page.locator('#sh-help')).toHaveClass(/on/);
  await expect(h.page.locator('#htopic [aria-pressed="true"]')).toHaveText('Power');
  await expect(h.page.locator('#htpl')).toContainText('The power is out');
  await h.context.close();
});

test('V6 help: eight topics, a 911 link, and the house phone only for a signed-in stay', async ({ browser }) => {
  const h = await open(browser, { ci: -1 });
  await openSheet(h.page, 'help');
  await expect(h.page.locator('#htopic button')).toHaveCount(8);
  await expect(h.page.locator('#sh-help a[href="tel:911"]')).toBeVisible();
  await expect(h.page.locator('#sh-help [data-og-tel]')).toBeVisible();
  await h.context.close();
  const v = await newPage(browser, {}); await seed(v.context, { cg_guest_until: String(Date.now() + 9e9), cg_guest_name: 'Pia' }); await ready(v.page);
  await openSheet(v.page, 'help');
  await expect(v.page.locator('#sh-help [data-og-tel]')).toBeHidden();
  await v.context.close();
});

test('V7 explore: one map button on the cover, Getting around first, GrabTaxi suggested and never as a rule', async ({ browser }) => {
  const h = await open(browser, { ci: -1 });
  await go(h.page, 'city');
  expect(await h.page.evaluate(() => { const c = document.querySelector('#city-around'), p = document.querySelector('#places'); return !!(c.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING); })).toBe(true);
  await expect(h.page.locator('#city-around')).toContainText('We suggest GrabTaxi first');
  expect(await h.page.evaluate(() => document.body.innerText + [...document.querySelectorAll('.sheet,.ch')].map((e) => e.textContent).join(' '))).not.toMatch(/not GrabCar/i);
  await h.page.locator('#city .cover [data-open="nearby"]').click();
  await expect(h.page.locator('#sh-nearby')).toHaveClass(/on/);
  await expect(h.page.locator('#np-off .nearby > *')).toHaveCount(6);
  await h.context.close();
});

test('V8 dining and ordering open short; See all shows the rest and stays open through a redraw', async ({ browser }) => {
  const h = await open(browser, { ci: -1 });
  for (const [ch, box, n] of [['table', '#dining', 6], ['orderin', '#orders', 8]]) {
    await go(h.page, ch);
    const all = await h.page.locator(box + ' > *').count();
    const seen = () => h.page.locator(box + ' > *').evaluateAll((l) => l.filter((e) => !e.hidden && e.offsetHeight).length);
    expect(await seen()).toBe(n);
    const b = h.page.locator(box + ' + .moreb button');
    await expect(b).toContainText('See all ' + all);
    await b.click();
    expect(await seen()).toBe(all);
    await expect(h.page.locator(box + ' + .moreb')).toHaveCount(0);
  }
  await h.context.close();
});

test('V9 check-out: the greeting only on the day, the postcard below the five checks, all five say done', async ({ browser }) => {
  for (const [ci, co, title] of [[-2, 0, /^Good (morning|afternoon|evening), Maria$/], [-1, 2, /^Before you go$/]]) {
    const h = await open(browser, { ci, co });
    await go(h.page, 'farewell');
    await expect(h.page.locator('#fwh')).toHaveText(title);
    expect(await h.page.evaluate(() => !!(document.querySelector('#checks').compareDocumentPosition(document.querySelector('#post')) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
    await expect(h.page.locator('#ckcount')).toHaveText("Five little things, and you're all set.");
    for (let i = 0; i < 5; i++) await h.page.locator('#checks .ckc').nth(i).click();
    await expect(h.page.locator('#ckcount')).toHaveText('Beautifully done.');
    await expect(h.page.locator('#done')).toHaveClass(/on/);
    await h.context.close();
  }
});

test('V10 a guest never sees Preview tools; no picture or text hides behind an em dash in the new copy', async ({ browser }) => {
  const h = await open(browser, { ci: -1 });
  await openSheet(h.page, 'concierge');
  await expect(h.page.locator('#stagebtn')).toBeHidden();
  expect(await h.page.evaluate(() => [...document.querySelectorAll('.ch,.sheet')].map((e) => e.textContent).join(' ').includes('\u2014'))).toBe(false);
  await h.context.close();
});
