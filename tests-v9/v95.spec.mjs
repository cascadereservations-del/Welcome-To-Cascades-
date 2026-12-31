import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { newPage, seed, stay, ready, addDays, TODAY, TOK_GUEST } from './helpers.mjs';

/* v9.5: the name under the letter and the postcard comes from settings, never from the page. */
const signed = (extra = {}) => ({ ...stay({ name: 'Maria', ci: TODAY, co: addDays(TODAY, 2), token: TOK_GUEST }), ...extra });
const lines = (page) => page.evaluate(() => ['.letter', '.back'].map((r) => { const s = document.querySelector(r + ' .sig'); return (s.hidden ? '' : s.textContent) + '|' + document.querySelector(r + ' .team').textContent; }));

test('S1 no name in the page itself', () => { expect(readFileSync(new URL('../index.html', import.meta.url), 'utf8')).not.toContain('Marifel'); });
test('S2 the saved name signs the letter and the postcard, as text only, and stays for offline', async ({ browser }) => {
  const h = await newPage(browser); h.mock.sign = 'Ana <b>x</b>';
  await seed(h.context, signed()); await ready(h.page);
  await expect(h.page.locator('.letter .sig')).toHaveText('Ana <b>x</b>');
  expect(await lines(h.page)).toEqual(Array(2).fill('Ana <b>x</b>|& The Cascade Team'));
  expect(await h.page.evaluate(() => localStorage.getItem('cg_sign'))).toContain('Ana');
  h.mock.sign = null; await h.page.reload(); await ready(h.page);
  expect((await lines(h.page))[0]).toBe('Ana <b>x</b>|& The Cascade Team');
  await h.context.close();
});
test('S3 without a saved name the team signs, with no gap or stray sign', async ({ browser }) => {
  const h = await newPage(browser); await seed(h.context, signed()); await ready(h.page);
  expect(await lines(h.page)).toEqual(Array(2).fill('|The Cascade Team'));
  await h.context.close();
});
