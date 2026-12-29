import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import { apiResponse } from "../tests/helpers/market-fixtures.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
async function asset(name) {
  let path = root;
  for (const part of name.split("/")) {
    path = join(path, part);
    if ((await lstat(path)).isSymbolicLink()) throw Error(name);
  }
  return readFile(path);
}

function fixtures() {
  const samples = {};
  for (const route of ["overnight", "overnight/verify", "overnight/verify/history", "backtest/overnight", "market/breadth",
    "swing", "swing?scenario=strongContinuation", "swing/verify", "surveillance-board", "institutional", "margin",
    "fundamentals", "app-version", "broker/settings", "sources", "trades", "markets"]) {
    const {body, status} = apiResponse(new URL("/api/" + route, "https://example.invalid"), "GET", "populated");
    if (status) throw Error(route);
    samples[route] = body;
  }
  return "export default " + JSON.stringify(samples).replaceAll("固定 fixture", "合成示範").replaceAll("官方資料", "合成行情") + ";";
}

// Start with an empty destination. Never publish the checkout or a server data directory.
export async function buildPages(out) {
  await mkdir(out);
  for (const file of "demo.css demo.js icon.svg index.html lab-results.json lab.css lab.html lab.mjs poster.jpg stock-cockpit.mp4 traces.json".split(" ")) {
    await writeFile(join(out, file), await asset("demo/" + file));
  }
  // Pages 根目錄對應 demo/，共用重播頁已發布的渲染引擎。
  const lab = (await asset("demo/lab-model.mjs")).toString();
  await writeFile(join(out, "lab-model.mjs"), lab.replace("../quote-renderer.js", "./replay/quote-renderer.js"));
  const target = join(out, "replay");
  await mkdir(target);
  await mkdir(join(target, "fonts"));
  for (const file of ["index.html", "controls.css", "controls.mjs", "frame.mjs", "model.mjs",
    "faults.html", "faults.css", "faults.mjs", "fault-engine.mjs"]) {
    await writeFile(join(target, file), await asset("replay/" + file));
  }
  for (const file of ["broker-stream.mjs", "date-utils.mjs", "styles.css", "appearance.css", "appearance.js", "portfolio-risk.js", "quote-alert-core.js", "quote-renderer.js", "lucide.min.js", "icon.svg", "fonts/LICENSE-IBM-PLEX.txt",
    ...["Medium","SemiBold","Bold"].map(weight => "fonts/IBMPlexMono-" + weight + "-Latin1.woff2")]) {
    await writeFile(join(target, file), await asset(file));
  }
  // Only change startup coordination and presentation copy in the generated bundle.
  const app = (await asset("app.js")).toString();
  if (!app.trimEnd().endsWith("initializeApp();")) throw Error("Review replay startup");
  await writeFile(join(target, "app.js"), app.trimEnd().slice(0,-"initializeApp();".length)
    .replaceAll("官方資料","合成資料").replaceAll("官方行情","合成行情").replaceAll("官方 /","重播 /").replaceAll("MIS 成交","模擬成交")
    .replaceAll("官方歷史","合成歷史").replaceAll("備註已分享給所有帳號","備註僅存於本次重播")
    .replaceAll("所有帳號共見","本次重播可見").replaceAll("每 10 秒","每 5 秒")
    + "window.replayBoot = initializeApp();\n");
  const html = (await asset("index.html")).toString();
  const manifest = '<link rel="manifest" href="manifest.json" />';
  const script = '<script defer src="app.js"></script>';
  const appearance = '<script src="appearance.js"></script>';
  if (![manifest, script, appearance].every(tag => html.includes(tag))) throw Error("Review updated shell before deploying replay");
  const preview = html.replace(appearance, '<script src="appearance.js" data-preview></script>');
  await writeFile(join(target, "terminal.html"), preview.replace(manifest,
    `<meta http-equiv="Content-Security-Policy" content="connect-src 'none';worker-src 'none';form-action 'none';object-src 'none';base-uri 'none'">
    <link rel="stylesheet" href="controls.css">`).replace(script, '<script type="module" src="frame.mjs"></script>'));
  await writeFile(join(target, "samples.mjs"), fixtures());
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await mkdir("test-results", {recursive:true});
  await buildPages("test-results/pages");
}
