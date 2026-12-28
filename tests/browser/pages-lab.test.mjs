// Pages 行情實驗只載入子路徑內的靜態檔，在真實 Chromium 驗證報告、實測與取消。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildPages } from '../../scripts/build-pages.mjs';
import { chromium } from 'playwright';
import { scenario } from '../../demo/lab-model.mjs';

const site = 'https://example.test/stock-cockpit/';
const assets = new Set(['replay/quote-renderer.js', 'lab.html', 'lab.css', 'lab.mjs', 'lab-model.mjs', 'lab-results.json', 'icon.svg']);
const cases = ['none', 'one', 'ten', 'all', 'rotate', 'reverse'];

async function exercise(browser, out, width, missingReport = false) {
  const touch = width < 600;
  const page = await browser.newPage({
    viewport: { width, height: 840 }, hasTouch: touch, isMobile: touch, serviceWorkers: 'block',
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = route.request().url();
    const file = url.slice(site.length);
    if (!url.startsWith(site) || !assets.has(file)) {
      errors.push(url);
      return route.abort();
    }
    if (missingReport && file === 'lab-results.json') return route.fulfill({ status: 503 });
    return route.fulfill({ path: join(out, file) });
  });

  const act = async selector => {
    const button = page.locator(selector);
    if (touch) await button.tap();
    else await button.press('Enter');
  };
  const rows = page.locator('#quotes > .quote[data-code]');
  const snapshot = () => rows.evaluateAll(nodes => nodes.map(n => [n.dataset.code, n.textContent]));
  const source = value => page.locator(`#results[data-source="${value}"]`).waitFor();
  const track = async index => {
    const row = rows.nth(index);
    assert.equal(await row.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#stockReadout b').innerText(), await row.getAttribute('data-code'));
    assert.equal(await page.locator('#quotes [tabindex="0"]').count(), 1);
    assert.ok(await row.evaluate(n => {
      const rect = n.getBoundingClientRect(), list = n.parentElement.getBoundingClientRect();
      return rect.top >= list.top - 1 && rect.bottom <= list.bottom + 1;
    }));
  };
  const initial = missingReport ? 'unavailable' : 'report';
  let report;
  const check = async (count, key, result = initial) => {
    await source(result);
    await page.locator('#run:enabled').waitFor();
    assert.ok(await page.locator('#stop').isHidden());
    assert.equal(await page.locator('button[data-count][aria-pressed=true]').getAttribute('data-count'), String(count));
    assert.equal(await page.locator('button[data-case][aria-pressed=true]').getAttribute('data-case'), key);
    const { after, moved } = scenario(count, key);
    const codes = await rows.evaluateAll(nodes => nodes.map(n => n.dataset.code));
    assert.equal(codes.length, count);
    assert.deepEqual(codes, after.map(row => row.code));
    assert.equal(await page.locator('#movedCount').innerText(), String(moved));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('button[data-count],button[data-case],#run')].every(button => {
        const box = button.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && box.left >= -1 && box.right <= innerWidth + 1;
      })), `${width}px ${count} ${key} ${result}`);
    const times = await Promise.all(['#oldTime', '#newTime'].map(async id => Number(await page.locator(id).innerText())));
    if (result === 'report') {
      assert.deepEqual(times, report[count][key]);
      assert.equal(await page.locator('#difference').evaluate(n => n.hasAttribute('data-slower')), times[1] > times[0]);
    }
    if (result === 'unavailable') assert.ok(times.every(t => !(t > 0)));
    if (result === 'local') assert.ok(times.every(t => Number.isFinite(t) && t > 0));
  };
  try {
    const [response] = await Promise.all([page.waitForResponse(site + 'lab-results.json'), page.goto(site + 'lab.html')]);
    assert.equal(response.status(), missingReport ? 503 : 200);
    if (!missingReport) report = await response.json();
    await check(1000, 'rotate');
    assert.equal(await page.locator('nav a[href="./"]').evaluate(link => link.href), site);
    await track(0);
    await act('#prev');
    await track(999);
    await act('#next');
    await track(0);
    const plot = page.locator('#diagram');
    const firstCurve = await page.locator('#trace').getAttribute('d');
    if (touch) await plot.tap();
    else await plot.click();
    assert.notEqual(await page.locator('#trace').getAttribute('d'), firstCurve);
    if (!touch) {
      for (const [key, index] of [['End', 999], ['Home', 0], ['ArrowDown', 1], ['ArrowUp', 0]]) {
        await page.locator('#quotes [tabindex="0"]').press(key);
        await track(index);
        assert.ok(await rows.nth(index).evaluate(n => n === document.activeElement));
      }
    }
    assert.deepEqual(await page.locator('button[data-case]').evaluateAll(nodes => nodes.map(n => n.dataset.case).sort()), [...cases].sort());
    assert.equal(await page.locator('button[data-count]').count(), 2);
    await act('[data-case="reverse"]');
    await check(1000, 'reverse');
    if (!touch) {
      const before = await snapshot();
      await act('#run');
      await source('running');
      assert.ok(await page.locator('button[data-count="260"]').isDisabled());
      await page.locator('#stop').waitFor();
      await act('#stop');
      await check(1000, 'reverse');
      assert.deepEqual(await snapshot(), before);
    }
    await act('[data-count="260"]');
    await check(260, 'reverse');
    if (!touch || missingReport) {
      await act('#run');
      await source('running');
      await check(260, 'reverse', 'local');
      assert.ok((await page.locator('#status').innerText()).trim());
      if (missingReport) assert.ok(await page.locator('#switch').isHidden());
      else {
        const time = await page.locator('#newTime').innerText();
        await act('#switch');
        await check(260, 'reverse');
        await act('#switch');
        await check(260, 'reverse', 'local');
        assert.equal(await page.locator('#newTime').innerText(), time);
      }
    }
    // 切換後應回到該組的報告或無報告狀態，不能沿用上次實測。
    for (const key of touch ? ['rotate'] : cases.slice(0, -1)) {
      await act(`[data-case="${key}"]`);
      await check(260, key);
      assert.ok(await page.locator('#switch').isHidden());
      if (!touch && key === 'ten') {
        const before = await snapshot();
        await act('#run');
        await check(260, key, 'local');
        assert.deepEqual(await snapshot(), before);
      }
    }
    await act('[data-count="1000"]');
    await check(1000, 'rotate');
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

test('Pages 行情實驗可用鍵盤或觸控切換、取消，報告失敗仍能本機實測', { timeout: 60000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'stock1-lab-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const out = join(dir, 'pages');
  await buildPages(out);
  const browser = await chromium.launch();
  try {
    for (const width of [320, 390, 1280]) await exercise(browser, out, width);
    await exercise(browser, out, 390, true);
  } finally {
    await browser.close();
  }
});
