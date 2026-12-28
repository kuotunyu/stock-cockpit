import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium, webkit } from 'playwright';
import { bootServer } from '../helpers/test-server.mjs';
import { visibleNav } from '../helpers/browser-fixtures.mjs';

const engines = process.env.STOCK1_QUOTE_WEBKIT === '1' ? [chromium, webkit] : [chromium];
for (const engine of engines) test(`個人備份下載、預覽與還原 · ${engine.name()}`, { timeout: 120000 }, async t => {
  const server = await bootServer({ env: { UPDATE_CHECK: 'off', DISABLE_CLOSE_SCHEDULER: '1' } });
  t.after(() => server.close());
  const browser = await engine.launch();
  t.after(() => browser.close());
  const [name, value] = server.cookie.split('=');
  const read = async () => (await server.api('/api/watchlists')).json();
  const write = async code => {
    const { rev } = await read();
    const result = await server.api('/api/watchlists', {
      method: 'PUT', body: JSON.stringify({ rev, lists: { 1: [code], 2: [], 3: [] } }),
    });
    assert.equal(result.status, 200);
  };
  for (const width of [390, 1440]) {
    await write('2330');
    const mobile = width < 500;
    const page = await browser.newPage({ viewport: { width, height: 844 }, serviceWorkers: 'block',
      isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce' });
    page.setDefaultTimeout(12000);
    await page.context().addCookies([{ name, value, url: server.baseUrl }]);
    const press = locator => mobile ? locator.tap() : locator.click();
    await page.goto(server.baseUrl);
    await press(visibleNav(page, 'more'));
    await press(page.locator('[data-setting="backup"]'));
    const [file] = await Promise.all([page.waitForEvent('download'),
      press(page.locator('[data-action="download-personal-backup"]:visible'))]);
    const buffer = await readFile(await file.path());
    assert.deepEqual(JSON.parse(buffer).data.watchLists[1], ['2330']);
    await write('0050');
    await press(page.locator('[data-action="open-personal-restore"]'));
    const [preview] = await Promise.all([page.waitForResponse(r => r.url().endsWith('/restore/preview')),
      page.locator('#personalBackupFile').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer })]);
    assert.equal(preview.status(), 200);
    assert.deepEqual((await read()).lists[1], ['0050']);
    const modal = page.locator('#personalBackupModal [role=dialog]');
    assert.ok(await modal.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    const apply = page.locator('[data-action="restore-personal-backup"]');
    assert.ok(await apply.isDisabled());
    await page.locator('#personalBackupConfirm').check();
    await page.locator('#personalBackupPassword').fill('test-admin-pw');
    const [restored] = await Promise.all([page.waitForResponse(r => r.url().endsWith('/personal-data/restore')), press(apply)]);
    assert.equal(restored.status(), 200);
    await modal.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#personalBackupPassword').inputValue(), '');
    assert.deepEqual((await read()).lists[1], ['2330']);
    await page.close();
  }
});
