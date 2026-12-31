import { test, expect } from '@playwright/test';
import { newPage, ready } from './helpers.mjs';

const go = async (page, id) => page.evaluate((x) => document.getElementById(x).scrollIntoView({ behavior: 'instant', inline: 'start' }), id);
const vis = (page, sel) => page.locator(sel).evaluate((e) => getComputedStyle(e).visibility);

test('postcard: the face turned away is hidden, on load and after each turn', async ({ browser }) => {
  const h = await newPage(browser); await ready(h.page); await go(h.page, 'farewell');
  for (const [front, back] of [['hidden', 'visible'], ['visible', 'hidden'], ['hidden', 'visible']]) {
    await expect.poll(() => vis(h.page, '#pfront')).toBe(front);
    await expect.poll(() => vis(h.page, '#pfront span')).toBe(front);
    await expect.poll(() => vis(h.page, '.face.back')).toBe(back);
    await h.page.locator('#turn').evaluate((e) => e.click());
  }
  await h.context.close();
});

for (const width of [320, 390, 925]) {
  for (const fs of ['16px', '20.8px']) test(`quirks at ${width} px, text ${fs}: postmark and postcard text fit, help topics stay inside, taps are 44 px`, async ({ browser }) => {
    const h = await newPage(browser, { width, codeFirst: true }); await ready(h.page);
    await h.page.evaluate((v) => document.documentElement.style.setProperty('--fs', v), fs);
    await go(h.page, 'farewell');
    const r = await h.page.evaluate(() => {
      const pm = document.querySelector('#pmdate'); const box = document.querySelector('.back');
      const q = document.createRange(); q.selectNodeContents(pm);
      return { pmW: q.getClientRects().length && Math.max(...[...q.getClientRects()].map((x) => x.width)), pmBox: pm.offsetWidth, backOver: box.scrollHeight - box.clientHeight };
    });
    expect(r.pmW).toBeLessThan(r.pmBox * 1.15); // rotated range box; the date line sits inside the ring
    expect(r.backOver).toBeLessThanOrEqual(1);
    await h.page.evaluate(() => document.querySelector('[data-open="wifi"]').click());
    await expect(h.page.locator('#sh-wifi')).toHaveClass(/on/);
    expect(await h.page.locator('#sh-wifi').evaluate((e) => [...e.querySelectorAll('.card,.card *')].filter((x) => x.scrollWidth > x.clientWidth + 1 && x.clientWidth).map((x) => x.className || x.tagName))).toEqual([]);
    await h.page.keyboard.press('Escape');
    await expect(h.page.locator('#sh-wifi')).not.toHaveClass(/on/);
    await h.page.evaluate(() => document.querySelector('[data-open="help"]').click());
    await expect(h.page.locator('#sh-help')).toHaveClass(/on/);
    expect(await h.page.locator('#sh-help').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    const small = await h.page.evaluate(() => [...document.querySelectorAll('#htopic button, .ph .nx, a[href^="tel:"]')].filter((x) => x.offsetHeight && x.offsetHeight < 44).map((x) => x.outerHTML.slice(0, 80)));
    expect(small).toEqual([]);
    await h.context.close();
  });
}

test('fold arrows sit in the middle of their circle, closed and open', async ({ browser }) => {
  const h = await newPage(browser); await ready(h.page);
  const off = await h.page.evaluate(() => [...document.querySelectorAll('.chev')].map((e) => {
    const c = getComputedStyle(e, '::before');
    const ink = parseFloat(c.width) / 2 + parseFloat(c.width) * Math.SQRT2 / 4; // vertical middle of the drawn arrow inside its box
    const y = e.clientHeight / 2 + parseFloat(c.marginTop) + ink;
    const x = e.clientWidth / 2 + parseFloat(c.marginLeft) + parseFloat(c.width) / 2;
    return { pos: c.position, dy: Math.abs(y - e.clientHeight / 2), dx: Math.abs(x - e.clientWidth / 2) };
  }));
  expect(off.length).toBe(12); // v9.4: weather or emergency folds, four on the arriving sheet, six how-to notes
  for (const o of off) { expect(o.pos).toBe('absolute'); expect(o.dy).toBeLessThan(1.6); expect(o.dx).toBeLessThan(1); }
  await h.context.close();
});

test('welcome letter: the postmark stays clear of the greeting with large text', async ({ browser }) => {
  for (const width of [320, 390]) {
    const h = await newPage(browser, { width }); await ready(h.page);
    await h.page.evaluate(() => document.documentElement.style.setProperty('--fs', '20.8px'));
    const gap = await h.page.evaluate(() => {
      const g = document.createRange(); g.selectNodeContents(document.querySelector('#dear'));
      const a = g.getBoundingClientRect(); const b = document.querySelector('#pmin').getBoundingClientRect();
      return Math.max(a.top - b.bottom, b.left - a.right);
    });
    expect(gap).toBeGreaterThanOrEqual(0);
    await h.context.close();
  }
});
