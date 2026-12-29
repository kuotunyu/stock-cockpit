import { mkdir, writeFile } from "node:fs/promises";
import { runExperiment } from "./quote-latency-browser.mjs";

const smoke = process.argv.includes("--smoke");
const engine = process.argv.includes("--webkit") ? "webkit" : "chromium";
const width = process.argv.includes("--mobile") ? 390 : 1440;
const historical = process.argv.includes("--historical");
const result = await runExperiment({ engine, width, historical, repeats: smoke ? 1 : 20 });
const dir = new URL("../test-results/browser/", import.meta.url);
await mkdir(dir, { recursive: true });
const file = new URL(`latency-${historical ? "" : "incremental-"}${engine}-${width}${smoke ? "-smoke" : ""}.json`, dir);
await writeFile(file, JSON.stringify(result) + "\n");
console.log(file.href);
console.table(result.summary);
