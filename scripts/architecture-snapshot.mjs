// 固定比較第 1 階段前與第 15 階段後，直接解析 Git 物件，不載入服務或讀取工作樹。
import { execFileSync } from "node:child_process";
import { posix } from "node:path";
import vm from "node:vm";

function measure(revision) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  const source = new Map();
  function read(file) {
    if (!source.has(file)) source.set(file, git("show", revision + ":" + file));
    return source.get(file);
  }
  const lines = file => read(file).trimEnd().split("\n").length;
  const graph = new Map();
  const cycles = [];
  function visit(file, path = []) {
    if (path.includes(file)) {
      cycles.push([...path.slice(path.indexOf(file)), file]);
      return;
    }
    if (graph.has(file)) return;
    const parsed = new vm.SourceTextModule(read(file), { identifier: file });
    const imports = parsed.moduleRequests?.map(r => r.specifier) ?? parsed.dependencySpecifiers;
    const local = new Set(imports.filter(id => id.startsWith(".")).map(id => posix.join(posix.dirname(file), id)));
    graph.set(file, local);
    for (const child of local) visit(child, [...path, file]);
  }
  visit("server.mjs");
  const manifest = read("server.mjs").match(/const sourceFiles = \[([\s\S]*?)\];/)?.[1];
  const files = [...graph.keys()];
  return {
    revision, serverLines: lines("server.mjs"), appLines: lines("app.js"),
    localFiles: files.length, directImports: graph.get("server.mjs").size,
    reachableLines: files.reduce((sum, f) => sum + lines(f), 0),
    edges: [...graph.values()].reduce((sum, targets) => sum + targets.size, 0),
    cycles, missingFromFingerprint: manifest == null ? null : files.filter(f => !manifest.includes('"' + f + '"')),
  };
}

for (const ref of ["67b47ea", "6e7fc2f"]) console.log(JSON.stringify(measure(ref), null, 2));
