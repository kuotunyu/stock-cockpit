import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

const site = 'https://example.test/stock-cockpit/';
const assets = new Set(['index.html', 'demo.css', 'demo.js', 'poster.jpg', 'traces.json', 'icon.svg']);

test('Pages 子路徑可切換發布順序，手機觸控和桌面鍵盤都保留首次計畫', async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [320, 390, 1440]) {
      const touch = width < 600;
      const page = await browser.newPage({ viewport: { width, height: 840 }, hasTouch: touch, isMobile: touch });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', route => {
        const url = route.request().url();
        const file = url.slice(site.length) || 'index.html';
        // 刻意模擬無影片的環境，核對替代文字與互動頁可獨立使用。
        if (url === site + 'stock-cockpit.mp4') return route.fulfill({ status: 404 });
        if (!url.startsWith(site) || !assets.has(file)) {
          errors.push(url);
          return route.abort();
        }
        return route.fulfill({ path: fileURLToPath(new URL('../../demo/' + file, import.meta.url)) });
      });
      await page.goto(site);
      await page.waitForSelector('#trail tr');
      const lab = page.locator('a[href="lab.html"]');
      assert.ok(await lab.isVisible());
      assert.equal(await lab.evaluate(link => link.href), site + 'lab.html');
      const active = page.locator('[aria-pressed="true"]');
      for (const order of ['ABA', 'BAB', 'ABA']) {
        const button = page.locator('[data-order="' + order + '"]');
        if (touch) await button.tap();
        else await button.press('Enter');
        assert.equal(await active.getAttribute('data-order'), order);
        const expected = order === 'ABA' ? ['2330 · 100'] : ['2330 · 200', '1101 · 100'];
        const tracked = page.locator('#trail td:last-child');
        assert.equal(await tracked.count(), 3);
        for (const cell of await tracked.all()) {
          assert.deepEqual(await cell.locator('div').allTextContents(), expected);
        }
        assert.match(await page.locator('#trail tr:last-child th').innerText(), /沿用第 1 版/);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth &&
          [...document.querySelectorAll('td, th')].every(cell => cell.scrollWidth <= cell.clientWidth + 1) &&
          [...document.querySelectorAll('button')].every(button => button.getBoundingClientRect().height >= 44)));
      }
      assert.equal(await page.locator('video').getAttribute('playsinline'), '');
      assert.deepEqual(await page.locator('[data-time]').evaluateAll(buttons => buttons.map(b => +b.dataset.time)), [0, 7, 14, 24]);
      await page.locator('summary').click();
      assert.match(await page.locator('details').innerText(), /仍只追蹤首次發布的 2330/);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
