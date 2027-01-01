import { test, expect } from '@playwright/test';
import { newPage, seed, stay, ready, addDays, TODAY, TOK_GUEST, TOK_STAFF, WIFI, URL_ROOT } from './helpers.mjs';

/* Opened inside the Cascade Staff app: a parent page of the same address holds __csGuide, and every saved value lives there. */
const snap = (p) => p.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()) + '|' + document.cookie);
async function framed(h, data) {
  await h.page.evaluate(([d, url]) => { window.__csGuide = d; document.body.innerHTML = '<iframe style="position:fixed;inset:0;width:100%;height:100%"></iframe>'; document.querySelector('iframe').src = url; }, [data, URL_ROOT]);
  const f = await (await h.page.waitForSelector('iframe')).contentFrame(); await f.waitForSelector('.letter', { state: 'attached' }); return f;
}
const staff = () => ({ cg_staffdev: '1', ch_v2_token: JSON.stringify(TOK_STAFF), ch_v2_guestName: '"Ana"', ch_v2_isAdmin: 'true', ch_v2_verified: 'true', ch_v2_firstSeenMs: String(Date.now()) });

test('F1 signed in as staff from the app, and nothing on this phone is read or changed', async ({ browser }) => {
  const h = await newPage(browser); await seed(h.context, stay({ name: 'Maria', ci: TODAY, co: addDays(TODAY, 2), token: TOK_GUEST })); await ready(h.page);
  const before = await snap(h.page); const f = await framed(h, staff());
  await expect(f.locator('body')).toContainText('Ana'); await expect(f.locator('body')).not.toContainText('Maria');
  await expect.poll(() => h.page.evaluate(() => window.__csGuide.cg_secrets || '')).toContain(WIFI.pass);
  expect(await snap(h.page)).toBe(before); await h.context.close();
});
test('F2 without a session it is the name page, as a guest finds it', async ({ browser }) => {
  const h = await newPage(browser); await seed(h.context, stay({ name: 'Maria', ci: TODAY, co: addDays(TODAY, 2), token: TOK_GUEST })); await ready(h.page);
  const before = await snap(h.page); const f = await framed(h, { cg_staffdev: '1' });
  await expect(f.locator('input[placeholder="Your first name"]:visible')).toBeVisible(); expect(await snap(h.page)).toBe(before); await h.context.close();
});
test('F3 by itself, or in a frame with no app around it, the guide keeps its values on the phone', async ({ browser }) => {
  const h = await newPage(browser); await seed(h.context, stay({ name: 'Maria', ci: TODAY, co: addDays(TODAY, 2), token: TOK_GUEST })); await ready(h.page);
  expect(await h.page.evaluate(() => window.__cgMem)).toBe(null);
  const f = await framed(h, undefined); await expect(f.locator('body')).toContainText('Maria'); await h.context.close();
});
