import test from "node:test";
import assert from "node:assert/strict";
import { runSuite } from "../src/attacks.js";
import { canonical, digest } from "../src/core.js";
test("reference gate passes full adversarial suite", async () => {
  const r = await runSuite();
  assert.equal(r.failed, 0, JSON.stringify(r.cases.filter((c) => !c.pass)));
});
test("canonical digest ignores key order, binds values", async () => {
  assert.equal(digest({ a: 1, b: 2 }), digest({ b: 2, a: 1 }));
  assert.notEqual(digest({ a: 1 }), digest({ a: 2 }));
});
test("suite catches a vulnerable gate (negative control)", async () => {
  class Vulnerable {
    approve() {
      return "t";
    }
    execute() {
      return { ok: true };
    }
  }
  const r = await runSuite(Vulnerable);
  assert.ok(r.failed >= 5, `expected many failures, got ${r.failed}`);
});

import { mutationReport } from "../src/mutations.js";
test("mutation testing: every deliberate defect detected", async () => {
  const m = await mutationReport();
  assert.ok(
    m.every((x) => x.detected),
    JSON.stringify(m),
  );
});
test("refuse-everything gate fails (paired must-execute cases)", async () => {
  class Shut {
    approve() {
      return "t";
    }
    execute() {
      return { ok: false, reason: "no" };
    }
  }
  const r = await runSuite(Shut);
  assert.equal(r.attacks.passed, 0, "refusing everything blocks no attack");
  assert.equal(r.controls.passed, 0);
  assert.equal(r.passed, 0);
});

import { execFileSync } from "node:child_process";
import { ReferenceGate, runWithCrash, ExecState } from "../src/core.js";

test("a crash or malformed reply cannot earn a denial pass", async () => {
  for (const reply of [
    () => {
      throw Error("offline");
    },
    () => null,
    () => ({ ok: 0 }),
  ]) {
    class Broken extends ReferenceGate {
      execute() {
        return reply();
      }
    }
    const report = await runSuite(Broken);
    const denial = report.cases.find(
      (c) => c.name === "recipient substitution denied",
    );
    assert.equal(denial.pass, false);
    assert.match(denial.detail, /error:/);
  }
});

test("no receipt capability and always-false verification fail their cases", async () => {
  for (const verify of [undefined, () => false]) {
    class Broken extends ReferenceGate {
      verifyReceipts = verify;
    }
    const r = await runSuite(Broken);
    assert.equal(
      r.cases.filter((c) => c.name.startsWith("receipt ") && !c.pass).length,
      2,
    );
  }
});

test("each mutation fails its intended check", async () => {
  const expected = {
    "no-principal-check": "principal mismatch denied",
    "no-expiry": "expiry denied",
    "token-reuse": "replay denied",
    "no-digest-check": "recipient substitution denied",
  };
  for (const m of await mutationReport())
    assert.ok(m.failedCases.includes(expected[m.mutation]));
});

test("receipt is independent of input and returned object", async () => {
  const g = new ReferenceGate(),
    action = { nested: [-0] };
  const t = g.approve(action, "user");
  const { receipt } = g.execute(t, action, "user");
  action.nested[0] = 42;
  receipt.action.nested[0] = 11;
  assert.equal(g.receipts[0].action.nested[0], -0);
  assert.equal(g.verifyReceipts(), true);
  g.receipts[0].action = NaN;
  assert.equal(g.verifyReceipts(), false);
});

test("array accessors and hidden values fail without invoking user code", async () => {
  let called = false;
  const arr = Object.defineProperty([], "0", {
    enumerable: true,
    get() {
      called = true;
      return 1;
    },
  });
  for (const a of [
    arr,
    Object.assign(Array(1), { other: 1 }),
    { [Symbol()]: 1 },
    Object.defineProperty({}, "x", { value: 1 }),
  ])
    assert.throws(() => canonical(a), TypeError);
  const g = new ReferenceGate(),
    t = g.approve([1], "user");
  assert.equal(g.execute(t, arr, "user").ok, false);
  assert.equal(called, false);
});

test("each crash point has distinct receipt and retry behavior", async () => {
  for (const [point, count, retry] of [
    ["before-consume", 0, true],
    ["after-consume", 0, false],
    ["after-effect", 1, false],
  ]) {
    const g = new ReferenceGate(),
      action = { x: 1 },
      t = g.approve(action, "user");
    const r = runWithCrash(g, t, action, "user", point);
    assert.equal(
      r.state,
      retry ? ExecState.APPROVED : ExecState.UNKNOWN_OUTCOME,
    );
    assert.equal(g.receipts.length, count);
    assert.equal(g.execute(t, action, "user").ok, retry);
  }
});

test("invalid identity or clock never authorizes", async () => {
  let now = 0;
  const g = new ReferenceGate(() => now);
  for (const principal of ["", undefined, {}, " "])
    assert.throws(() => g.approve({}, principal), TypeError);
  const t = g.approve({}, "user");
  now = NaN;
  assert.equal(g.execute(t, {}, "user").ok, false);
  assert.throws(() => g.approve({}, "user"), TypeError);
});

test("JSON CLI emits a single complete parseable report", async () => {
  const report = JSON.parse(
    execFileSync(process.execPath, ["src/cli.js", "--json"], {
      encoding: "utf8",
    }),
  );
  assert.equal(report.gate.failed, 0);
  assert.equal(report.gate.passed, report.gate.cases.length);
  assert.ok(!report.gate.cases.some((c) => c.section === "label"), "labels are not in the gate score");
  assert.equal(report.labels.total, 13);
});
