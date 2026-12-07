const { test, expect } = require('@playwright/test');

// An iPhone 13 held upright: the panel is 390 pt wide, so every widget gets the full width and about twice its height.

async function seed(page, widgets, size = { width: 390, height: 844 }) {
  await page.goto('/panel/style.css');
  await page.evaluate((widgets) => {
    localStorage.clear();
    localStorage.setItem('pb-editor-screen', 'phone');
    localStorage.setItem('pb-demo-config', JSON.stringify({ night: { enabled: false }, shortcuts: [],
      display: { idleReturnSec: 0 }, pages: [{ id: 'fit', title: 'Fit', enabled: true, widgets }] }));
  }, widgets);
  await page.setViewportSize(size);
  await page.goto('/panel/');
}

// The iOS app's theme, with the insets an iPhone 13 held sideways gives it: 47 pt each side for the notch, 21 pt below
// for the home indicator. A browser has no insets, so they are written in.
async function iosSideways(page) {
  await page.addStyleTag({ path: require('path').resolve(__dirname, '../../ios/PhoneBox/PhoneBox/Resources/iOSTheme.css') });
  await page.addStyleTag({ content: ':root { --pad-l: 47px; --pad-r: 47px; } .page { padding-bottom: 38px; } #dots:not(.pagebar) { bottom: 21px; }' });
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

test('sideways in the iOS app, a 2 × 2 ring card keeps its reset time and a four-line command card its last line', async ({ page }) => {
  await seed(page, [
    { id: 'ring', type: 'quotaring', x: 0, y: 0, w: 2, h: 2, options: { provider: 'claude', limit: 0 } },
    { id: 'cmd', type: 'command', x: 2, y: 0, w: 3, h: 2, options: { title: 'Leftover processes' } },
  ], { width: 844, height: 390 });
  await iosSideways(page);
  await expect(page.locator('.w-quotaring .g-sub')).not.toBeEmpty();
  await page.evaluate(() => {
    const original = window.fetch;
    window.fetch = (url, init) => !String(url).includes('/api/widget/') ? original(url, init) : Promise.resolve(new Response(JSON.stringify({
      output: 'checked: 10:30\nstopped 24h: 0\nlast: 11-27 21:03\nkept 24h: 0', at: Date.now() - 8000, ok: true, running: false, durationMs: 187,
    }), { headers: { 'content-type': 'application/json' } }));
  });
  await page.locator('.w-command').click(); // a tap reruns the command
  await expect(page.locator('.w-command .cmd-o')).toContainText('kept 24h: 0');

  const fit = await page.evaluate(() => {
    const inside = (el) => { const c = el.closest('.w').getBoundingClientRect(), r = el.getBoundingClientRect(); return r.top >= c.top && r.bottom <= c.bottom; };
    const ring = document.querySelector('.w-quotaring');
    const out = document.querySelector('.w-command .cmd-o');
    return {
      card: Math.round(ring.getBoundingClientRect().height),
      textInside: [...ring.querySelectorAll('.g-label, .g-sub')].every((el) => inside(el) && el.scrollHeight <= el.clientHeight + 1),
      outFits: out.scrollHeight <= out.clientHeight + 1,
      outSize: parseFloat(getComputedStyle(out).fontSize),
    };
  });
  expect(fit.card).toBeLessThan(115); // the short card the phone gives, not a browser's taller one
  expect(fit.textInside).toBe(true);
  expect(fit.outFits).toBe(true);
  expect(fit.outSize).toBeGreaterThanOrEqual(9);
});
