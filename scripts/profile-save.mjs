// 僅在獨立的合成量測程序匯入 persistence.mjs 時插入時間戳。磁碟上的伺服器與重啟子程序維持原樣。
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSyntheticDb } from './verification-diagnostics.mjs';
import { backendMeasurement, describeSamples, MEASUREMENT, validateMeasurementOptions } from './verification-measurement.mjs';

const persistenceURL = new URL('../persistence.mjs', import.meta.url).href;
const serverURL = new URL('../server.mjs', import.meta.url).href;
const phases = [
  'beforeQueue', 'queue', 'load', 'draftStringify', 'draftParse', 'mutateAndPrepare',
  'serialize', 'prepareFile', 'write', 'sync', 'close', 'rename', 'directory', 'publish', 'response',
];

// 每個插入點都必須唯一。實作若改變就停止，避免產出看似合理的空白或錯位樣本。
export function instrumentServer(source, layout) {
  assert.ok(['pretty', 'compact'].includes(layout));
  let code = source.replaceAll('\r\n', '\n');
  function replace(anchor, replacement) {
    const start = code.indexOf(anchor);
    assert.ok(start >= 0 && start === code.lastIndexOf(anchor), '找不到唯一量測位置 ' + anchor);
    code = code.replace(anchor, () => replacement);
  }
  function after(anchor, key) {
    replace(anchor, anchor + ' if (span) span.' + key + ' = performance.now();');
  }
  replace('dbMutationPendingCount += 1;', 'const span = {beforeQueue: performance.now()}; dbMutationPendingCount += 1;');
  after('const operation = dbMutationQueue\n      .then(async () => {', 'queue');
  after('const liveDb = await loadDb();', 'load');
  after('const baselineText = JSON.stringify(liveDb);', 'draftStringify');
  after('const draft = JSON.parse(baselineText);', 'draftParse');
  replace('await enqueueSave(draft, true);', 'await enqueueSave(draft, true, span);');
  replace('async function enqueueSave(db, fromMutation) {', 'async function enqueueSave(db, fromMutation, span) {');
  const payload = 'const payload = `${JSON.stringify(db, null, 2)}\\n`;';
  replace(payload, 'if (span) span.mutateAndPrepare = performance.now(); ' +
    (layout === 'compact' ? payload.replace(', null, 2', '') : payload) +
    ' if (span) span.serialize = performance.now();');
  replace('writeFileAtomic(dbPath, payload)', 'writeFileAtomic(dbPath, payload, span)');
  replace('function writeFileAtomic(path, data) {', 'function writeFileAtomic(path, data, span) {');
  after('const handle = await open(tmpPath, "wx");', 'prepareFile');
  after('await handle.writeFile(data, { encoding: "utf8" });', 'write');
  after('\n          await handle.sync();', 'sync');
  after('\n          await handle.close();', 'close');
  after('await renameAtomicTemp(tmpPath, path);', 'rename');
  after('await syncDirectory(dirname(path));', 'directory');
  replace('Object.assign(liveDb, draft);',
    'Object.assign(liveDb, draft); span.publish = performance.now(); completedSpans.push({span, personal: !!result?.lists});');
  return code + '\nconst completedSpans = []; export function drainSpans() { return completedSpans.splice(0); }\n';
}

// 同一筆 PUT 從送出到讀完 HTTP body，各段依相鄰邊界相減。時間只用同程序的單調時鐘。
export function splitPut({ start, ms }, span) {
  const row = { total: ms };
  let previous = start;
  for (const name of phases) {
    const end = name === 'response' ? start + ms : span[name];
    assert.ok(Number.isFinite(end) && end >= previous, '缺少時間戳或順序錯誤 ' + name);
    row[name] = end - previous;
    previous = end;
  }
  return row;
}

export function summarizePuts(rows) {
  assert.equal(rows.length, MEASUREMENT.repeats);
  const { p50, p95 } = describeSamples(rows.map(row => row.total));
  // 同耗時按輸入順序排列，避免並列時誤取更早的另一筆。
  const order = rows.map((_, i) => i).sort((a, b) => rows[a].total - rows[b].total);
  const atP95 = order[Math.ceil(rows.length * .95) - 1];
  assert.equal(rows[atP95].total, p95);
  return { p50, p95, atP95, rows };
}

async function main(args) {
  assert.equal(args.length, 3, '用法：node scripts/profile-save.mjs 20 raw pretty');
  const { days, format } = validateMeasurementOptions(args[0], args[1]);
  const layout = args[2];
  assert.ok(['pretty', 'compact'].includes(layout));
  const { registerHooks } = await import('node:module');
  assert.equal(typeof registerHooks, 'function', '此診斷請使用 Node.js 24');
  const hook = registerHooks({
    load(url, context, nextLoad) {
      const result = nextLoad(url, context);
      if (url !== serverURL && url !== persistenceURL) return result;
      assert.equal(process.env.NODE_ENV, 'test');
      assert.equal(process.env.PORT, '0');
      assert.equal(process.env.STOCK1_SKIP_LISTEN, '1');
      assert.equal(process.env.DB_PATH, undefined);
      assert.equal(dirname(resolve(process.env.DATA_DIR)), resolve(tmpdir()));
      assert.match(basename(process.env.DATA_DIR), /^stock1-test-/);
      if (url === serverURL) {
        return { ...result, source: Buffer.from(result.source).toString('utf8') + '\nexport { drainSpans } from "./persistence.mjs";\n' };
      }
      return { ...result, source: instrumentServer(Buffer.from(result.source).toString('utf8'), layout) };
    },
  });
  const isolated = [], queued = [];
  try {
    const data = await backendMeasurement(days, format, buildSyntheticDb, (mod, index, alone, concurrent) => {
      const spans = mod.drainSpans();
      if (index < 0) return;
      // 每輪恰為獨立 PUT、兩筆背景進度提交、並發 PUT。背景耗時已落在後者的等待中。
      assert.deepEqual(spans.map(s => s.personal), [true, false, false, true]);
      isolated.push(splitPut(alone, spans[0].span));
      queued.push(splitPut(concurrent, spans[3].span));
    });
    const { databaseBytes, evidenceFingerprint } = data.composition;
    return {
      fixture: data.fixture, layout, databaseBytes, evidenceFingerprint,
      concurrentGetMs: data.samples.readDuringSaveMs.raw,
      isolated: summarizePuts(isolated), queued: summarizePuts(queued),
    };
  } finally {
    hook.deregister();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(await main(process.argv.slice(2))));
}
