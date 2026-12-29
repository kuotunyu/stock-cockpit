import test from "node:test";
import assert from "node:assert/strict";
import * as modules from "node:module";
import { join } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium, webkit } from "playwright";
import { bootServer } from "../helpers/test-server.mjs";
import { surveillanceRoutes } from "../helpers/fixtures.mjs";

test("模擬 SDK → 本機券商 API → 原生 EventSource，單檔及多檔登出後關閉", {
  timeout: 45000, skip: !modules.registerHooks,
}, async () => {
  const hooks = modules.registerHooks({
    resolve(name, context, next) {
      return name === "fubon-neo"
        ? { url: new URL("../helpers/fake-broker.mjs", import.meta.url).href, shortCircuit: true }
        : next(name, context);
    },
  });
  const srv = await bootServer({ routes: surveillanceRoutes() });
  const browser = await (process.env.STOCK1_QUOTE_WEBKIT === "1" ? webkit : chromium).launch();
  try {
    const dir = join(srv.dataDir, "certs");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "sample.pfx"), "fixture");
    for (const codes of [["2330"], ["2330","0050"]]) {
      const save = await srv.api("/api/broker/settings", { method: "POST", body: JSON.stringify({
        personalId: "test-only", password: "test", certPassword: "test", certPath: "sample.pfx",
      }) });
      assert.equal(save.status, 200);
      const page = await browser.newPage();
      await page.goto(srv.baseUrl + "/styles.css");
      const frames = await page.evaluate(async codes => {
        const post = (url, data) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
        await post("/api/auth/login", { username: "admin", password: "test-admin-pw" });
        const snapshot = await (await post("/api/broker/test", { code: "2330" })).json();
        if (!snapshot.ok) throw new Error("fixture login failed");
        const feed = new EventSource("/api/broker/stream?code=" + codes.join("&code="));
        const result = [];
        return new Promise(resolve => {
          feed.onmessage = event => {
            result.push(JSON.parse(event.data));
            if (result.length === codes.length * 2) void post("/api/auth/logout", {});
          };
          feed.onerror = () => { feed.close(); resolve(result); };
        });
      }, codes);
      assert.deepEqual(frames.map(x => [x.kind, x.code]), ["ready","trade"].flatMap(kind => codes.map(code => [kind,code])));
      assert.equal(frames.at(-1).price, 1210);
      assert.ok(Number.isSafeInteger(frames.at(-1).receivedAt));
      await page.close();
    }
  } finally {
    await browser.close();
    await srv.close();
    hooks.deregister();
  }
});
