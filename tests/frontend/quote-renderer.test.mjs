import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import "../../quote-renderer.js";

const { createRenderer, stableQuotePositions } = globalThis.Stock1QuoteRenderer;

// Independent quadratic oracle for small lists, including new rows (-1).
function longest(indices) {
  const lengths = [];
  for (const value of indices) {
    let length = value < 0 ? 0 : 1;
    for (let i = 0; i < lengths.length; ++i) {
      if (indices[i] < value) length = Math.max(length, lengths[i] + 1);
    }
    lengths.push(length);
  }
  return Math.max(0, ...lengths);
}

test("all permutations through seven rows keep a maximum ordered subset and skip new rows", () => {
  function visit(prefix, remaining) {
    const indices = [-1, ...prefix, -1];
    const stable = stableQuotePositions(indices);
    assert.equal(stable.size, longest(indices));
    let previous = -1;
    for (const i of [...stable].sort((a, b) => a - b)) {
      assert.ok(indices[i] > previous);
      previous = indices[i];
    }
    for (const value of remaining) visit([...prefix, value], remaining.filter(n => n !== value));
  }
  visit([], [0, 1, 2, 3, 4, 5, 6]);
});

test("renderers isolate caches and reject ambiguous keys before changing the DOM", t => {
  const dom = new JSDOM("<main></main>");
  t.after(() => dom.window.close());
  const container = dom.window.document.querySelector("main");
  const template = stock => '<div data-code="' + stock.code + '">' + "<span></span>".repeat(6) + "</div>";
  const renderer = createRenderer(template);
  const views = ["A", "B", "C"].map(code => ({ code, spark: {} }));
  renderer.replace(container, views, views, "screener", true);
  const [a, b, c] = container.children;
  const duplicate = [views[1], views[1]];
  assert.equal(renderer.patch(container, duplicate, duplicate), false);
  assert.equal(createRenderer(template).patch(container, views, views), false);
  assert.deepEqual([...container.children], [a, b, c]);
  const next = [views[2], { code: "D", spark: {} }, views[0]];
  assert.ok(renderer.patch(container, next, next));
  assert.equal(container.firstElementChild, c);
  assert.equal(container.children[1].dataset.code, "D");
  assert.equal(container.lastElementChild, a);
  assert.equal(b.isConnected, false);
});
