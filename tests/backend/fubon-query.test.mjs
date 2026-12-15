import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import test from "node:test";

test("富邦 REST 用戶端能以 CommonJS 組合查詢參數，保留既有編碼與陣列", () => {
  const require = createRequire(import.meta.url);
  const fromClient = createRequire(require.resolve("fubon-neo/marketdata/rest/client.js"));
  const query = fromClient("query-string");
  const url = query.stringifyUrl({
    url: "https://example.invalid/quotes?market=A%2BB",
    query: { symbol: ["台 股", "^TWII"], limit: 0, skip: undefined },
  });
  assert.equal(url, "https://example.invalid/quotes?limit=0&market=A%2BB&symbol=%E5%8F%B0%20%E8%82%A1&symbol=%5ETWII");
});

test("鎖檔不能重新引入舊版 URI 解碼套件", () => {
  const lock = JSON.parse(readFileSync(new URL("../../package-lock.json", import.meta.url), "utf8"));
  for (const [path, pkg] of Object.entries(lock.packages)) {
    if (path.endsWith("/decode-uri-component") || pkg.name === "decode-uri-component") {
      assert.doesNotMatch(pkg.version, /^0\.(?:[0-4]\.|5\.0$)/, path);
    }
  }
});
