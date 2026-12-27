import { scenario } from './lab-model.mjs';

const byId = id => document.getElementById(id);
const quotes = byId('quotes');
const results = byId('results');
const run = byId('run');
const stop = byId('stop');
const toggle = byId('switch');
const choices = [...document.querySelectorAll('#controls button')];
const descriptions = {
  none: '報價與名次都不變。本機計時只等畫面回呼。',
  one: '只有第一檔改價，其餘股票連同名次都維持原樣。',
  ten: '每十檔約有一檔上漲，漲幅相同時按代號排序。',
  all: '全部股票從跌 3% 轉為漲 3%，名次不變。',
  rotate: '九組輪換，原本領先的一組排到最後。',
  reverse: '八組漲跌互換，整組排名顛倒。',
};

let count = 1000;
let key = 'rotate';
let report;
let local;
let active;
let batch;
let selected;
let metadata;

function validPair(pair) {
  return Array.isArray(pair) && pair.length === 2 && pair.every(n => Number.isFinite(n) && n > 0);
}

function comparison(useLocal = false, notice = '') {
  const pair = useLocal ? local : report?.[count]?.[key];
  const available = validPair(pair);
  const source = available ? (useLocal ? 'local' : 'report') : (report === undefined ? 'loading' : 'unavailable');
  results.dataset.source = source;
  byId('source').textContent = {
    report: '桌機報告 · p95', local: '本機實測 · 中位數', loading: '讀取報告中', unavailable: '報告未載入',
  }[source];
  toggle.hidden = !validPair(local) || !validPair(report?.[count]?.[key]);
  toggle.textContent = useLocal ? '看報告' : '看實測';
  const notes = {
    report: 'Chromium 每版 50 次。也可以用這台裝置測試精簡清單。',
    local: '精簡清單各測 3 次，取中位數。切換情境會清除本次結果。',
    loading: '讀取報告中，仍可執行本機實測。',
    unavailable: '無法讀取報告。可直接在這台裝置測試，或重新整理。',
  };
  byId('status').textContent = notice || notes[source];
  const [oldMs, newMs] = available ? pair.map(ms => Number(ms.toFixed(1))) : [0, 0];
  for (const [name, ms] of [['old', oldMs], ['new', newMs]]) {
    byId(name + 'Time').textContent = available ? ms.toFixed(1) : '—';
    byId(name + 'Bar').style.width = available ? (100 * ms / Math.max(oldMs, newMs)) + '%' : '0';
  }
  const delta = newMs - oldMs;
  const difference = byId('difference');
  difference.toggleAttribute('data-slower', delta > 0);
  difference.textContent = available
    ? delta === 0 ? '兩種方法耗時相同'
      : '原地更新' + (delta > 0 ? '多花 ' : '少花 ') + Math.abs(delta).toFixed(1) + ' ms（' +
        Math.abs(delta * 100 / oldMs).toFixed(1) + '%）'
    : '等待比較結果';
}

// 每檔都有一條曲線，合併成少數 SVG 路徑，避免再建一千個節點。
function curve(row, i) {
  const y = index => (2 + index * 196 / (count - 1)).toFixed(2);
  const left = y(row.beforeIndex), right = y(i);
  return `M0 ${left} C166.67 ${left} 333.33 ${right} 500 ${right}`;
}

function drawRanks() {
  const paths = { steady: [], shift: [], steadyLines: [], shiftLines: [] };
  batch.after.forEach((row, i) => {
    const group = row.moved ? 'shift' : 'steady';
    const path = curve(row, i);
    paths[group].push(path);
    if (i % Math.round(count / 48) === 0) paths[group + 'Lines'].push(path);
  });
  for (const [id, lines] of Object.entries(paths)) byId(id).setAttribute('d', lines.join(''));
  byId('context').textContent = descriptions[key];
  byId('keptCount').textContent = count - batch.moved;
  byId('movedCount').textContent = batch.moved;
  byId('diagram').setAttribute('aria-label', count + ' 檔股票更新前後的排名，需要搬動 ' + batch.moved + ' 列');
  document.querySelectorAll('.mid').forEach(n => n.textContent = count / 2);
  document.querySelectorAll('.end').forEach(n => n.textContent = count.toLocaleString('en-US'));
}

function trace(index, focus = false) {
  const prev = quotes.children[selected];
  if (prev) {
    prev.tabIndex = -1;
    prev.setAttribute('aria-pressed', 'false');
  }
  selected = index;
  const row = batch.after[index];
  const button = quotes.children[index];
  button.tabIndex = 0;
  button.setAttribute('aria-pressed', 'true');
  byId('trace').setAttribute('d', curve(row, index));
  const code = document.createElement('b');
  code.textContent = row.code;
  byId('stockReadout').replaceChildren(code, `第 ${row.beforeIndex + 1} → 第 ${index + 1} 名 · ${action(row)[1]}`);
  if (focus) button.focus({ preventScroll: true });
  // 只捲動行情清單，保留排名圖所在的頁面位置。
  const top = button.offsetTop - quotes.offsetTop;
  if (top < quotes.scrollTop || top + button.offsetHeight > quotes.scrollTop + quotes.clientHeight) {
    quotes.scrollTop = top - (quotes.clientHeight - button.offsetHeight) / 2;
  }
}

function action(row) {
  if (row.moved) return ['move', '搬動'];
  return row.changed ? ['edit', '原位更新'] : ['keep', '保留'];
}
function tone(row) {
  return row.change > 0 ? 'up' : row.change < 0 ? 'down' : 'flat';
}
function percent(row) {
  return (row.change > 0 ? '+' : '') + row.change.toFixed(2) + '%';
}
function rowLabel(row) {
  const { index, info } = metadata.get(row.code);
  return `${row.code}，第 ${info.beforeIndex + 1} 名到第 ${index + 1} 名，成交價 ${row.price}，漲跌幅 ${percent(row)}，總量 ${row.volume}，${action(info)[1]}`;
}

// 所有內容均來自 lab-model 的固定數值。名次與操作欄用同一對前後狀態標示兩種方法。
function markup(row) {
  const { index, info } = metadata.get(row.code);
  const [kind, verb] = action(info);
  return `<button class="quote ${tone(row)}" data-code="${row.code}" data-action="${kind}" tabindex="-1" aria-pressed="false" aria-label="${rowLabel(row)}">
    <span>${row.code}</span><span>${info.beforeIndex + 1} → ${index + 1}</span>
    <span class="number">${row.price}</span><span class="number optional">${percent(row)}</span>
    <span class="optional">${row.volume}</span>
    <svg class="number optional" viewBox="0 0 96 28" aria-hidden="true"><path d="${row.path}" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>
    <span>${verb}</span></button>`;
}

function choose() {
  local = null;
  batch = scenario(count, key);
  metadata = new Map(batch.after.map((info, index) => [info.code, { info, index }]));
  for (const button of choices) {
    const { count: size, case: name } = button.dataset;
    button.setAttribute('aria-pressed', String(size ? +size === count : name === key));
  }
  byId('summary').textContent = `合成行情共 ${count.toLocaleString('en-US')} 檔，${batch.changed.toLocaleString('en-US')} 檔變動`;
  quotes.innerHTML = batch.after.map(markup).join('');
  quotes.scrollTop = 0;
  drawRanks();
  trace(0);
  comparison();
}

// 兩組都使用同一個可見清單。每次從已完成排版的更新前畫面出發。
function rebuild(previous) {
  if (batch.changed === count) {
    quotes.innerHTML = batch.after.map(markup).join('');
    return;
  }
  if (!batch.changed) return;
  const template = document.createElement('template');
  template.innerHTML = batch.after.filter(row => row.changed).map(markup).join('');
  for (const row of batch.after) {
    if (row.changed) previous[row.beforeIndex].remove();
  }
  let anchor = null;
  for (let i = count - 1; i >= 0; i--) {
    const row = batch.after[i];
    if (row.changed) {
      const created = template.content.lastElementChild;
      quotes.insertBefore(created, anchor);
      anchor = created;
    } else anchor = previous[row.beforeIndex];
  }
}

function patch(previous) {
  if (!batch.changed) return;
  let anchor = null;
  for (let i = count - 1; i >= 0; i--) {
    const row = batch.after[i];
    const button = previous[row.beforeIndex];
    if (row.changed) {
      button.className = 'quote ' + tone(row);
      button.setAttribute('aria-label', rowLabel(row));
      const cells = button.children;
      cells[2].textContent = row.price;
      cells[3].textContent = percent(row);
      if (row.volume !== batch.before[row.beforeIndex].volume) cells[4].textContent = row.volume;
      cells[5].firstElementChild.setAttribute('d', row.path);
    }
    if (row.moved) {
      if (quotes.moveBefore) quotes.moveBefore(button, anchor);
      else quotes.insertBefore(button, anchor);
    }
    anchor = button;
  }
}

function verify(previous, update) {
  if (quotes.childElementCount !== count) throw new Error('清單長度有誤');
  for (let i = 0; i < count; i++) {
    const row = batch.after[i], button = quotes.children[i];
    const cells = button.children;
    const retained = button === previous[row.beforeIndex];
    if (retained !== (update === patch || !row.changed) || button.dataset.code !== row.code ||
        button.className !== 'quote ' + tone(row) || button.getAttribute('aria-label') !== rowLabel(row) ||
        cells[2].textContent !== String(row.price) ||
        cells[3].textContent !== percent(row) || cells[4].textContent !== String(row.volume) ||
        cells[5].firstElementChild.getAttribute('d') !== row.path) throw new Error('清單不一致');
  }
}

const twoFrames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
function measuring(busy) {
  run.hidden = busy;
  stop.hidden = !busy;
  quotes.inert = busy;
  for (const id of ['controls', 'prev', 'next']) byId(id).disabled = busy;
  (busy ? stop : run).focus({ preventScroll: true });
}

function finish(notice) {
  active = null;
  quotes.innerHTML = batch.after.map(markup).join('');
  measuring(false);
  trace(selected);
  comparison(Boolean(local), notice);
}

async function measure() {
  if (active) return;
  const token = active = {};
  const samples = new Map([[rebuild, []], [patch, []]]);
  local = null;
  toggle.hidden = true;
  results.dataset.source = 'running';
  byId('source').textContent = '本機實測中';
  byId('difference').removeAttribute('data-slower');
  byId('difference').textContent = '正在比較相同的報價與排名…';
  for (const name of ['old', 'new']) {
    byId(name + 'Bar').style.width = '0';
    byId(name + 'Time').textContent = '—';
  }
  measuring(true);
  try {
    for (let round = 0; round <= 3; round++) {
      byId('status').textContent = round ? `正在實測第 ${round} / 3 輪，請停留在此分頁。` : '正在暖機，這一輪不計入結果。';
      for (const update of round % 2 ? [rebuild, patch] : [patch, rebuild]) {
        quotes.innerHTML = batch.before.map(markup).join('');
        quotes.scrollTop = 0;
        const previous = [...quotes.children];
        await twoFrames();
        if (active !== token) return;
        const start = performance.now();
        update(previous);
        await twoFrames();
        const elapsed = performance.now() - start;
        if (active !== token) return;
        verify(previous, update);
        if (round) samples.get(update).push(elapsed);
      }
    }
    local = [rebuild, patch].map(update => samples.get(update).sort((a, b) => a - b)[1]);
    finish();
  } catch {
    if (active === token) finish('實測未完成，已還原清單。請再試一次。');
  }
}

for (const button of choices) {
  button.addEventListener('click', () => {
    if (active || button.getAttribute('aria-pressed') === 'true') return;
    if (button.dataset.count) count = +button.dataset.count;
    else key = button.dataset.case;
    choose();
  });
}
byId('prev').addEventListener('click', () => trace((selected + count - 1) % count));
byId('next').addEventListener('click', () => trace((selected + 1) % count));
byId('diagram').addEventListener('click', event => {
  if (active) return;
  const bounds = event.currentTarget.getBoundingClientRect();
  const t = (event.clientX - bounds.left) / bounds.width;
  const target = ((event.clientY - bounds.top) * 200 / bounds.height - 2) * (count - 1) / 196;
  // 曲線的 x 控制點等距，y 的兩端切線水平。按點選位置找最近的一條。
  const weight = t * t * (3 - 2 * t);
  let nearest = 0, distance = Infinity;
  batch.after.forEach((row, i) => {
    const d = Math.abs(row.beforeIndex * (1 - weight) + i * weight - target);
    if (d < distance) {
      nearest = i;
      distance = d;
    }
  });
  trace(nearest);
});
quotes.addEventListener('click', event => {
  const row = event.target.closest('.quote');
  if (row) trace(metadata.get(row.dataset.code).index);
});
quotes.addEventListener('keydown', event => {
  const dest = { ArrowUp: Math.max(0, selected - 1), ArrowDown: Math.min(count - 1, selected + 1), Home: 0, End: count - 1 };
  if (Object.hasOwn(dest, event.key)) {
    event.preventDefault();
    trace(dest[event.key], true);
  }
});
run.addEventListener('click', measure);
toggle.addEventListener('click', () => comparison(results.dataset.source !== 'local'));
stop.addEventListener('click', () => finish('已停止實測，未保留未完成的結果。'));
document.addEventListener('visibilitychange', () => {
  if (active && document.hidden) finish('切換分頁已停止計時。回到此頁後可重新實測。');
});

choose();
for (const id of ['controls', 'prev', 'next', 'run']) byId(id).disabled = false;
fetch('./lab-results.json').then(response => {
  if (!response.ok) throw new Error('讀取報告失敗');
  return response.json();
}).then(data => { report = data; }).catch(() => { report = null; }).finally(() => {
  if (!active) comparison(Boolean(local));
});
