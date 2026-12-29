import { createAppWindow } from "../tests/helpers/dom-harness.mjs";

// 離線控制第二批的完成順序，觀察真實 loadMarketData 的提交點。
for (const fail of [false, true]) {
  const app = await createAppWindow();
  try {
    app.evalIn(`
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      dataState.error = "";
      window.trace = { batches: [], merged: [], checks: 0 };
      getSelectedSource = () => "official";
      getTrackedQuoteCodes = () => ["2330", ...Array.from({ length: 100 }, (_, i) => String(3000 + i))];
      state.selectedCode = "2330";
      state.screen = "watch";
      fetchApi = async path => {
        const params = new URL(path, "https://example.invalid").searchParams;
        const codes = params.get("codes").split(",");
        trace.batches.push({ first: codes[0], count: codes.length, priority: params.get("priority") });
        if (trace.batches.length === 2) await new Promise((resolve, reject) => {
          window.release = resolve;
          window.failBatch = () => reject(new Error("slow batch failed"));
        });
        return { ok: true, quotes: codes.map(code => ({ code, price: 100 })) };
      };
      mergeOfficialQuote = (stock, quote) => trace.merged.push(quote.code);
      upsertStockFromQuote = quote => trace.merged.push(quote.code);
      checkPriceAlerts = () => { trace.checks++; };
      window.round = loadMarketData({ live: true, renderNow: false });
    `);
    await app.settle();
    const read = () => app.evalIn(`JSON.stringify({
      selected: trace.merged.includes("2330"), checks: trace.checks, error: dataState.error
    })`);
    console.log(app.evalIn("JSON.stringify(trace.batches)"), "waiting", read());
    app.evalIn(fail ? "failBatch()" : "release()");
    const result = await app.evalIn("window.round");
    console.log(fail ? "failed" : "complete", read(), "return", result);
  } finally {
    app.cleanup();
  }
}
