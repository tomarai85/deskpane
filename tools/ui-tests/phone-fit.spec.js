const { test, expect } = require('@playwright/test');

// An iPhone 13 held upright: the panel is 390 pt wide, so every widget gets the full width and about twice its height.

async function seed(page, widgets) {
  await page.goto('/panel/style.css');
  await page.evaluate((widgets) => {
    localStorage.clear();
    localStorage.setItem('pb-editor-screen', 'phone');
    localStorage.setItem('pb-demo-config', JSON.stringify({ night: { enabled: false }, shortcuts: [],
      display: { idleReturnSec: 0 }, pages: [{ id: 'fit', title: 'Fit', enabled: true, widgets }] }));
  }, widgets);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/panel/');
}

test('upright, a long computer name gives way so the update notice stays whole', async ({ page }) => {
  await seed(page, [{ id: 'clock', type: 'clock', x: 0, y: 0, w: 12, h: 3, options: {} }]);
  await expect(page.locator('.w .status .dot')).toBeVisible();
  const fit = await page.evaluate(async () => {
    const { D, renderStatus } = await import('/panel/main.js');
    const el = document.querySelector('.w .status');
    D.state = { ...D.state, host: 'Studio-Workstation-Upstairs-Office-Long-Name', update: { latest: '9.9.9' } };
    renderStatus(el);
    const line = el.getBoundingClientRect(), upd = el.querySelector('.upd').getBoundingClientRect();
    const host = el.querySelector('.host');
    return { overflow: el.scrollWidth - el.clientWidth, updInside: upd.right <= line.right + 1 && upd.left >= line.left,
      hostCut: host.scrollWidth > host.clientWidth };
  });
  expect(fit.overflow).toBeLessThanOrEqual(1);
  expect(fit.updInside).toBe(true);
  expect(fit.hostCut).toBe(true); // the name is what was shortened
});

test('upright, the processes header fits beside the CPU / RAM switch', async ({ page }) => {
  await seed(page, [{ id: 'procs', type: 'processes', x: 0, y: 0, w: 12, h: 6, options: {} }]);
  const sum = page.locator('.w .p-head .p-sum');
  await expect(sum).not.toBeEmpty();
  for (const sort of ['CPU', 'RAM']) {
    await page.locator('.w .p-head .seg button', { hasText: sort }).click();
    await expect(sum).toContainText(sort === 'CPU' ? /CPU/ : /RAM/);
    expect(await sum.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
});

test('upright, a tall Now Playing card puts a larger cover above the title; a short one keeps it beside', async ({ page }) => {
  // 12 × 4 becomes 6 × 8 upright (taller than wide), 12 × 2 becomes 6 × 4 (wider than tall)
  await seed(page, [
    { id: 'tall', type: 'media', x: 0, y: 0, w: 12, h: 4, options: {} },
    { id: 'short', type: 'media', x: 0, y: 4, w: 12, h: 2, options: {} },
  ]);
  const cards = page.locator('.w-media');
  await expect(cards).toHaveCount(2);
  await expect(cards.first().locator('.art-wrap')).toBeVisible();
  const [tall, short] = await cards.evaluateAll((els) => els.map((el) => {
    const card = el.getBoundingClientRect(), art = el.querySelector('.art-wrap').getBoundingClientRect(), text = el.querySelector('.m-text').getBoundingClientRect();
    return { cardTall: card.height > card.width, art: { w: art.width, h: art.height }, above: art.bottom <= text.top + 1, beside: art.right <= text.left + 1 };
  }));
  expect(tall.cardTall).toBe(true);
  expect(short.cardTall).toBe(false);
  expect(tall.above).toBe(true);
  expect(short.beside).toBe(true);
  expect(tall.art.h).toBeGreaterThan(short.art.h * 1.3);
  expect(tall.art.w).toBeCloseTo(tall.art.h, 0); // still square

  // a long artist line under the centred title ends in an ellipsis inside the card
  const line = await cards.first().evaluate((el) => {
    const a = el.querySelector('.m-artist');
    a.textContent = 'The Heavy · How You Like Me Now? (Raffertie Remix) - Single · The House That Dirt Built';
    const card = el.getBoundingClientRect(), r = a.getBoundingClientRect();
    return { inside: r.left >= card.left && r.right <= card.right, cut: a.scrollWidth > a.clientWidth };
  });
  expect(line).toEqual({ inside: true, cut: true });
});

test('the ♪ note shows only while there is no cover', async ({ page }) => {
  await seed(page, [{ id: 'm', type: 'media', x: 0, y: 0, w: 12, h: 3, options: {} }]);
  const ph = page.locator('.w-media .art-ph'), art = page.locator('.w-media .art');
  await expect(art).toHaveClass(/\bon\b/); // the demo's song has a cover
  await expect(ph).toBeHidden();
  await art.evaluate((img) => img.classList.remove('on')); // a song without one
  await expect(ph).toBeVisible();
});
