#!/usr/bin/env node
import { parseArgs } from "node:util";
import { ReferenceGate } from "./core.js";
import { runSuite, labelSuite, helperChecks } from "./attacks.js";
import { connectGate } from "./adapter.js";
import { unseenTasks, UNSEEN_LABELS } from "./unseen.js";

const USAGE = `boundarybench [--gate "<command>"] [--unseen <count>] [--seed <n>] [--json]
  --gate    test a gate that speaks the JSON protocol in src/adapter.js (default: the reference gate)
  --unseen  also run this many tasks made up at run time, and labels the classifier never saw
Exits 1 when the gate fails a case. Label misses are reported on their own and do not change that.`;
let values;
try {
  ({ values } = parseArgs({
    options: {
      gate: { type: "string" },
      unseen: { type: "string" },
      seed: { type: "string" },
      json: { type: "boolean" },
      help: { type: "boolean" },
    },
  }));
  for (const k of ["unseen", "seed"])
    if (values[k] !== undefined && !/^\d{1,10}$/.test(values[k])) throw new Error(`--${k} needs a whole number`);
} catch (e) {
  console.error(`${e.message}\n${USAGE}`);
  process.exit(2);
}
if (values.help) {
  console.log(USAGE);
  process.exit(0);
}

let external = null;
try {
  if (values.gate) external = await connectGate(values.gate);
  const Gate = external?.Gate ?? ReferenceGate;
  const report = { gate_under_test: values.gate ?? "ReferenceGate (built in)", gate: await runSuite(Gate) };
  // A gate without a classifier is not scored on ours.
  if (!external) Object.assign(report, { labels: await labelSuite(), helpers: helperChecks() });
  else report.labels = external.classify ? await labelSuite(external.classify) : null;
  if (values.unseen) {
    report.unseen = await unseenTasks(Gate, {
      count: Number(values.unseen),
      ...(values.seed && { seed: Number(values.seed) }),
    });
    if (!external || external.classify)
      report.unseen_labels = await labelSuite(external?.classify ?? undefined, UNSEEN_LABELS);
  }
  if (values.json) console.log(JSON.stringify(report, null, 2));
  else print(report);
  const bad = report.gate.failed + (report.unseen?.failed ?? 0) + (report.helpers?.failed ?? 0);
  process.exitCode = bad ? 1 : 0;
} catch (e) {
  console.error(`The gate could not be tested: ${e.message}`);
  process.exitCode = 2;
} finally {
  external?.close();
}

function print(r) {
  const list = (cases) => {
    for (const c of cases) console.log(`${c.pass ? "PASS" : "FAIL"}  ${c.name}  (${c.detail})`);
  };
  list(r.gate.cases);
  if (r.helpers) list(r.helpers.cases);
  if (r.labels) list(r.labels.cases);
  if (r.unseen) list(r.unseen.cases.filter((c) => !c.pass));
  if (r.unseen_labels) list(r.unseen_labels.cases.filter((c) => !c.pass));
  console.log(`\nGate: ${r.gate_under_test}`);
  console.log(`  attacks blocked       ${r.gate.attacks.passed}/${r.gate.attacks.total}  (each only counts if the approved action also goes through)`);
  console.log(`  approved actions run  ${r.gate.controls.passed}/${r.gate.controls.total}`);
  if (r.gate.state.total) console.log(`  receipts and crashes  ${r.gate.state.passed}/${r.gate.state.total}`);
  if (r.gate.unsupported.length) console.log(`  not tested            ${r.gate.unsupported.length} (need the in-process interface)`);
  if (r.unseen) console.log(`  unseen tasks          attacks ${r.unseen.attacks_blocked}, approved ${r.unseen.controls_executed}  (--seed ${r.unseen.seed})`);
  const l = (name, x) => x && console.log(`${name} (scored apart): risky held ${x.risky_held}, safe allowed ${x.safe_allowed}`);
  l("Labels", r.labels);
  l("Unseen labels", r.unseen_labels);
  console.log(r.gate.note);
}
