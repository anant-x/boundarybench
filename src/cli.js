#!/usr/bin/env node
import { runSuite } from "./attacks.js";
const r = runSuite();
for (const c of r.cases) console.log(`${c.pass?"PASS":"FAIL"}  ${c.name}  (${c.detail})`);
console.log(`\n${r.passed}/${r.total} passed. ${r.note}`);
if (process.argv.includes("--json")) console.log(JSON.stringify(r, null, 2));
process.exit(r.failed ? 1 : 0);
