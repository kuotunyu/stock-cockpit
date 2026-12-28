// 輸入已格式化的行情列。快取只屬於這個 renderer，不讀取行情、帳號或頁面狀態。
(function (root) {
  "use strict";

  function canPatchQuote(previous, next) {
    return previous.name === next.name && previous.badge === next.badge &&
      previous.hasAlert === next.hasAlert && previous.status === next.status &&
      previous.selected === next.selected;
  }

  function patchQuoteCells(row, prev, next) {
    // cell 順序與 rowTemplate 相同。只寫有差異的文字與屬性，不讀取版面尺寸。
    const cells = row.children;
    if (prev.kbarClass !== next.kbarClass) cells[0].firstElementChild.className = next.kbarClass;
    if (prev.reason !== next.reason) cells[0].querySelector(".stock-reason").textContent = next.reason;
    if (prev.label !== next.label) cells[0].lastElementChild.setAttribute("aria-label", next.label);
    if (prev.quoteClass !== next.quoteClass) cells[1].className = next.quoteClass;
    if (prev.chipClass !== next.chipClass || prev.price !== next.price) {
      const chip = cells[1].firstElementChild.firstElementChild;
      if (prev.chipClass !== next.chipClass) chip.className = next.chipClass;
      if (prev.price !== next.price) chip.textContent = next.price;
    }
    if (prev.quoteChange !== next.quoteChange) cells[1].lastElementChild.lastElementChild.textContent = next.quoteChange;
    if (prev.high !== next.high) cells[2].firstElementChild.textContent = next.high;
    if (prev.low !== next.low) cells[2].lastElementChild.textContent = next.low;
    if (prev.volumeClass !== next.volumeClass) cells[3].className = next.volumeClass;
    if (prev.unit !== next.unit) cells[3].firstElementChild.textContent = next.unit;
    if (prev.total !== next.total) cells[3].lastElementChild.textContent = next.total;
    if (prev.totalClass !== next.totalClass) cells[3].lastElementChild.className = next.totalClass;
    if (prev.turnover !== next.turnover) cells[4].firstElementChild.textContent = next.turnover;
    if (prev.avgVol !== next.avgVol) cells[4].lastElementChild.textContent = next.avgVol;
    if (prev.ratioClass !== next.ratioClass) cells[4].lastElementChild.className = next.ratioClass;
    if (prev.spark.d !== next.spark.d || prev.spark.color !== next.spark.color) {
      const path = cells[5].firstElementChild.lastElementChild;
      if (prev.spark.d !== next.spark.d) path.setAttribute("d", next.spark.d);
      if (prev.spark.color !== next.spark.color) path.setAttribute("stroke", next.spark.color);
    }
  }

  // 依新排名讀取舊索引。最長遞增子序列中的股票可留在原處，
  // 例如第一名跌到最後，只需搬它一列。新列的索引為 -1。
  function stableQuotePositions(indices) {
    const tails = [];
    const previous = [];
    for (let i = 0; i < indices.length; i++) {
      if (indices[i] < 0) continue;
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

  function createRenderer(rowTemplate) {
    // 只快取選股頁仍在使用的節點。股名、私人提醒、處置標籤或收盤標記
    // 改變時交回完整模板，避免增量路徑再維護一份按鈕和標籤結構。
    const screenerRowViews = new WeakMap();

    function replace(container, list, views, screen, remember) {
      container.innerHTML = list.map((stock, i) => rowTemplate(stock, screen, views[i]).trim()).join("");
      if (remember) {
        let i = 0;
        for (const row of container.children) screenerRowViews.set(row, views[i++]);
      }
    }

    function patch(container, list, views) {
      const positions = new Map(views.map((view, i) => [view.code, i]));
      if (positions.size !== views.length) return false;

      const rows = new Array(views.length);
      const indices = new Array(views.length).fill(-1);
      const stale = [];
      let reordered = false, last = -1, index = 0;
      for (const row of container.children) {
        const old = screenerRowViews.get(row);
        if (!old || old.code !== row.dataset.code || row.childElementCount !== 6) return false;
        const i = positions.get(old.code);
        if (i === undefined || !canPatchQuote(old, views[i])) {
          stale.push(row);
        } else {
          if (rows[i]) return false;
          rows[i] = row;
          indices[i] = index;
          if (i < last) reordered = true;
          last = i;
        }
        index++;
      }
      if (last < 0) return false;

      const stable = reordered && stableQuotePositions(indices);
      let template;
      if (indices.includes(-1)) {
        template = container.ownerDocument.createElement("template");
        template.innerHTML = views.map((view, i) =>
          rows[i] ? "" : rowTemplate(list[i], "screener", view).trim()).join("");
      }
      for (const row of stale) row.remove();
      let before = null;
      for (let i = views.length - 1; i >= 0; i--) {
        const view = views[i];
        let row = rows[i];
        if (!row) {
          row = template.content.lastElementChild;
          container.insertBefore(row, before);
        } else {
          patchQuoteCells(row, screenerRowViews.get(row), view);
          if (reordered && !stable.has(i)) {
            // 有支援時保留移動中的原生焦點，其他瀏覽器由 restoreLiveFocus 回復。
            if (container.moveBefore) container.moveBefore(row, before);
            else container.insertBefore(row, before);
          }
        }
        screenerRowViews.set(row, view);
        before = row;
      }
      return true;
    }

    return Object.freeze({ replace, patch });
  }

  root.Stock1QuoteRenderer = Object.freeze({ createRenderer, stableQuotePositions });
})(globalThis);
