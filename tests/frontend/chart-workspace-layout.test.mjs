import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createAppWindow } from "../helpers/dom-harness.mjs";

let app;
before(async () => {
  app = await createAppWindow();
  app.evalIn(`
    const bars = Array.from({ length: 60 }, (_, i) => ({
      date: new Date(Date.UTC(2026,7,i+1)).toISOString().slice(0,10),
      open: 1224, high: 1250, low: 1210, close: 1220.25+i/2, volumeLots: i+1,
      maShort: 1225.13+i/5, maMid: 1222.91+i/4, macd: {dif: 2, dea: -1, histogram: 3}
    }));
    const chartSample = {
      code: "2330", period: "day", candles: bars,
      trendLines: {
        resistance: { slope: 0.1, intercept: 1241.33, points: [{index:0}] },
        support: { slope: 0.2, intercept: 1211.16, points: [{index:0}] }
      },
      fibonacci: { active:true, levels: [0.236,0.382,0.5,0.618,0.786].map(ratio => ({ratio,price:1222+ratio})) }
    };
    window.plotTrace = (theme, width, height, enlarged, viewEnd) => {
      document.documentElement.dataset.theme = theme;
      const context = window.__mockCtx();
      const labels = [], hist = [];
      context.fillText = text => labels.push(text);
      prepareCanvas = () => ({ context, width, height });
      const g = drawTechnicalChart(chartSample, { canvas:{}, enlarged, viewStart:10, viewEnd });
      if (!enlarged) {
        context.fillRect = (x, y, w) => { if (context.fillStyle === chartPalette().oscUp) hist.push(x+w/2); };
        drawTechnicalMacdChart(chartSample, 10);
      }
      const centers = bars.slice(10).map((_,i) => g.indexToX(i+10));
      return JSON.stringify({g, labels, hist, centers});
    };
  `);
});
after(() => app.cleanup());

const trace = (theme,width,height,enlarged = false,end = 59) =>
  JSON.parse(app.evalIn(`plotTrace("${theme}",${width},${height},${enlarged},${end})`));

test("石墨窄圖留出更多 K 棒空間，價量與 MACD 共用每根中心，切回原版恢復原尺寸", () => {
  for (const width of [294,364,720]) {
    const classic = trace("classic",width,310);
    const next = trace("graphite",width,310);
    assert.equal(classic.g.chartWidth, width - 58 - (width < 520 ? 116 : 128) - 12);
    assert.ok(next.g.chartWidth > classic.g.chartWidth);
    assert.equal(next.hist.length,50);
    assert.deepEqual(next.hist,next.centers);
    assert.deepEqual(trace("classic",width,310),classic);
  }
});

test("放大圖移回較早時段，右軌價位、均線和最大量都跟隨視窗末根", () => {
  const {labels} = trace("graphite",390,760,true,24);
  for (const text of ["收 1232.25","MA5 1229.93","壓 1243.73","撐 1215.96","25"]) {
    assert.ok(labels.includes(text), text);
  }
  assert.ok(!labels.includes("收 1249.75"));
});

test("價位集中且高度有限，石墨標籤仍全部位於圖內、不重疊，優先保留收盤", () => {
  for (const [width,height] of [[320,570],[700,220],[820,330],[1440,790]]) {
    const {g,labels} = trace("graphite",width,height,true);
    assert.ok(labels.includes("收 1249.75"));
    assert.ok(g.laneLabelX + g.laneBadgeWidth <= width);
    let edge = g.top;
    for (const {y,h} of g.laneBadges) {
      assert.ok(y - h/2 >= edge);
      edge = y + h/2;
    }
    assert.ok(edge <= g.priceBottom);
  }
});
