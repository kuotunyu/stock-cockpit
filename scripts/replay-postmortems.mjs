// Reproduce specific historical failures without switching the user's checkout.
// Only the named source file changes between the two runs of each fixture.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const backend = ["package.json","tests/helpers/test-server.mjs","tests/helpers/fetch-mock.mjs","tests/helpers/fixtures.mjs"];
const background = "tests/frontend/background-price-alerts.test.mjs";
const cases = [
  {
    id:"fallback", fix:"80edab7de901237fbebc558f199bc4595b59661e",
    before:"1c02e68f2a18c7a13321b809eb717677addb2f3c",
    subject:"server.mjs", test:"tests/backend/quote-regression.test.mjs", pattern:"第二輪沒有成交價時",
    files:[...backend,"broker-stream.mjs","portfolio-risk.js","date-utils.mjs","cache-utils.mjs","stable-json.mjs",
      "verification-policy.mjs","verification-evidence.mjs"],
    evidence:["09:40:00","yahoo","10:00:00","mis-z","0: 95","0: 100"]
  },
  {
    id:"gap", fix:"0953356ec6610fa019919e265fa814e04b53fc1e",
    before:"2bac45dd6b49f1bc69639a22deeef9dac083d848",
    subject:"server.mjs", test:"tests/backend/swing-verify.test.mjs", pattern:"次日開盤口徑：第一根開盤",
    files:backend, evidence:["開盤已在停損下方","actual: 94"], at:"2026-09-07T10:00:00+08:00"
  },
  {
    id:"midnight", fix:"d48ab59568b6333f98e46ebfff0dcb38aaf035da",
    before:"c13aa2f520483737e6036a42b6408ae515ed26e0",
    subject:background, test:background, pattern:"分頁隱藏時到價仍會觸發",
    files:["app.js","index.html","tests/helpers/dom-harness.mjs","tests/helpers/fixtures.mjs"],
    evidence:["到價要被標記為已觸發","actual: ''"], at:"2026-08-21T02:00:00+08:00"
  }
];

function blob(revision,file) {
  return execFileSync("git",["--no-replace-objects","cat-file","blob",revision+":"+file],{cwd:root,maxBuffer:4*1024*1024});
}

async function replay(item,revision,expectFailure) {
  const cwd = await mkdtemp(join(root,"test-results/browser/postmortem-"));
  try {
    for (const file of new Set([...item.files,item.test,item.subject])) {
      const path=join(cwd,file);
      await mkdir(dirname(path),{recursive:true});
      await writeFile(path,blob(file===item.subject ? revision : item.fix,file));
    }
    const env = {TMP:cwd,TEMP:cwd,TMPDIR:cwd,PORT:"0",TZ:"Asia/Taipei",NO_COLOR:"1"};
    for (const key of ["PATH","SystemRoot","WINDIR","ComSpec"]) if(process.env[key]) env[key]=process.env[key];
    const args=["--test","--test-reporter=tap","--test-name-pattern="+item.pattern];
    if (item.at) {
      env.STOCK1_DATE_SWEEP_AT=item.at;
      args.push("--import",new URL("./date-sweep.mjs",import.meta.url).href);
    }
    const result=spawnSync(process.execPath,[...args,item.test],{cwd,env,encoding:"utf8",timeout:45000});
    if (result.error) throw result.error;
    const output=result.stdout+"\n"+result.stderr;
    const expectedFailure=result.status===1 && output.includes("ERR_ASSERTION") &&
      item.evidence.every(part=>output.includes(part)) && /# fail 1\b/.test(output);
    const passed=result.status===0 && /# pass 1\b/.test(output);
    const counts = /# tests 1\b/.test(output) && /# skipped 0\b/.test(output);
    if (!counts || !output.includes(item.pattern) || !(expectFailure?expectedFailure:passed)) {
      throw Error(item.id+" "+revision+" unexpected result\n"+output);
    }
    console.log(item.id,revision.slice(0,7),item.at??"固定報價",expectFailure?"重現預期失敗":"通過",item.pattern);
    if (expectFailure) console.log("  "+output.split("  error: ").at(-1).split("  code:")[0].trim().replace(/\s+/g," "));
  } finally {
    await rm(cwd,{recursive:true,force:true});
  }
}

await mkdir(join(root,"test-results/browser"),{recursive:true});
for (const item of cases) {
  if (item.id==="midnight") {
    await replay({...item,at:"2026-08-21T10:00:00+08:00"},item.before,false);
  }
  await replay(item,item.before,true);
  await replay(item,item.fix,false);
}
