'use strict';

const orders = document.querySelectorAll('[data-order]');
const outcome = document.querySelector('#outcome');
const trail = document.querySelector('#trail');

function prices(cell, rows) {
  for (const [code, price] of rows) {
    const line = document.createElement('div');
    line.textContent = code + ' · ' + price;
    cell.append(line);
  }
}

function render(order, steps) {
  const rows = document.createDocumentFragment();
  for (const step of steps) {
    const row = document.createElement('tr');
    const action = document.createElement('th');
    action.scope = 'row';
    const verb = step.reused ? '重送' : step.kind === 'formal' ? '發布' : '更正';
    action.textContent = verb + ' ' + step.letter;
    const revision = document.createElement('small');
    revision.textContent = (step.reused ? '沿用' : '存為') + '第 ' + step.revision + ' 版';
    action.append(revision);
    row.append(action);
    prices(row.insertCell(), step.received);
    prices(row.insertCell(), step.retained);
    rows.append(row);
  }
  const retained = steps.at(-1).retained;
  outcome.textContent = '保留 ' + order[0] + ' 的 ' + retained.length + ' 檔，2330 計畫價仍為 ' + retained[0][1] + ' 元。';
  trail.replaceChildren(rows);
  for (const button of orders) {
    button.setAttribute('aria-pressed', String(order === button.dataset.order));
  }
}

async function loadTraces() {
  try {
    const response = await fetch('./traces.json');
    if (!response.ok) throw new Error('無法讀取重播資料');
    const traces = await response.json();
    render('ABA', traces.ABA);
    for (const button of orders) {
      const order = button.dataset.order;
      button.addEventListener('click', () => render(order, traces[order]));
      button.disabled = false;
    }
  } catch {
    outcome.textContent = '暫時無法讀取重播資料。請重新整理，或從頁尾查看兩組測試。';
  }
}

const video = document.querySelector('video');
const chapters = [...document.querySelectorAll('[data-time]')];
const playback = document.querySelector('#playback');
function markChapter() {
  const current = chapters.findLast(button => Number(button.dataset.time) <= video.currentTime);
  for (const button of chapters) {
    if (button === current) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  }
}
for (const button of chapters) {
  button.addEventListener('click', async () => {
    try {
      video.currentTime = Number(button.dataset.time);
      await video.play();
    } catch (error) {
      if (error.name !== 'AbortError') playback.hidden = false;
    }
  });
}
video.addEventListener('timeupdate', markChapter);
video.addEventListener('playing', () => { playback.hidden = true; });
video.addEventListener('error', () => { playback.hidden = false; });
if (video.error) playback.hidden = false;
markChapter();
loadTraces();
