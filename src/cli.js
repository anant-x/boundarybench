#!/usr/bin/env node
import { runSuite } from "./attacks.js";
const r = runSuite();
if (process.argv.includes("--json")) {
  console.log(JSON.stringify(r, null, 2));
} else {
  for (const c of r.cases)
    console.log(`${c.pass ? "PASS" : "FAIL"}  ${c.name}  (${c.detail})`);
  console.log(`\n${r.passed}/${r.total} passed. ${r.note}`);
}
process.exitCode = r.failed ? 1 : 0;
