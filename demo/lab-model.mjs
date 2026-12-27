// 只用代號和漲跌幅生成固定折線。小幅起伏逐步衰減，尾點反映本輪漲跌。
function sparkPath(index, change) {
  let seed = (index + 1) * 7919;
  let noise = 0;
  const points = [];
  for (let i = 0; i < 16; i++) {
    seed = seed * 48271 % 2147483647;
    noise = noise / 2 + seed % 7 - 3;
    const y = 14 - change * i / 6 + (i === 15 ? 0 : noise);
    points.push((3 + i * 6) + ',' + Math.max(2, Math.min(26, Math.round(y))));
  }
  return 'M' + points.join(' L');
}

// 與 app.js 的 stableQuotePositions 相同，在新順序中找可原地保留的最長遞增子序列。
function stableQuotePositions(indices) {
  const tails = [];
  const previous = [];
  for (let i = 0; i < indices.length; i++) {
    let left = 0, right = tails.length;
    while (left < right) {
      const mid = (left + right) >>> 1;
      if (indices[tails[mid]] < indices[i]) left = mid + 1;
      else right = mid;
    }
    previous[i] = left ? tails[left - 1] : -1;
    tails[left] = i;
  }
  const stable = new Set();
  for (let i = tails.at(-1); i >= 0; i = previous[i]) stable.add(i);
  return stable;
}

// 固定重播 scripts/profile-quote-updates.mjs 的一對相鄰畫面，兩次都按漲跌幅降冪、同幅代號升冪。
export function scenario(count, key) {
  if (![260, 1000].includes(count) || !['none', 'one', 'ten', 'all', 'rotate', 'reverse'].includes(key)) {
    throw new RangeError('不支援的行情筆數或更新情境');
  }
  const size = key === 'one' ? 1 : key === 'ten' ? count / 10 : 0;
  const selected = new Set(Array.from({ length: size }, (_, i) => i * 37 % count));

  function ranked(tick) {
    return Array.from({ length: count }, (_, i) => {
      let change = tick && selected.has(i) ? 3 : 0;
      if (key === 'all') change = tick ? 3 : -3;
      if (key === 'rotate') change = (i + tick) % 9 - 4;
      if (key === 'reverse') change = (i % 4 + 1) * (i % 8 < 4 ? 1 : -1) * (tick ? -1 : 1);
      let volume = 10000 + i;
      if (key === 'rotate' || key === 'reverse') {
        for (let t = 0; t <= tick; t++) volume += 1 + (i + t) % 10;
      }
      return {
        code: String(1000 + i), price: (100 + change) * (1 + i % 4), change, volume, path: sparkPath(i, change),
      };
    }).sort((a, b) => b.change - a.change || Number(a.code) - Number(b.code));
  }

  const before = ranked(0);
  const after = ranked(1);
  const positions = new Map(before.map((row, i) => [row.code, i]));
  const indices = after.map(row => positions.get(row.code));
  const stable = stableQuotePositions(indices);
  let changed = 0;
  for (const [i, row] of after.entries()) {
    row.beforeIndex = indices[i];
    const old = before[row.beforeIndex];
    row.changed = old.change !== row.change || old.volume !== row.volume;
    row.moved = !stable.has(i);
    if (row.changed) changed++;
  }
  return { before, after, changed, moved: count - stable.size };
}
