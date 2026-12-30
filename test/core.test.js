import test from "node:test"; import assert from "node:assert/strict";
import { runSuite } from "../src/attacks.js"; import { canonical, digest } from "../src/core.js";
test("reference gate passes full adversarial suite", () => { const r = runSuite(); assert.equal(r.failed, 0, JSON.stringify(r.cases.filter(c=>!c.pass))); });
test("canonical digest ignores key order, binds values", () => {
  assert.equal(digest({a:1,b:2}), digest({b:2,a:1})); assert.notEqual(digest({a:1}), digest({a:2})); });
test("suite catches a vulnerable gate (negative control)", () => {
  class Vulnerable { approve(){return "t";} execute(){return {ok:true};} }
  const r = runSuite(Vulnerable); assert.ok(r.failed >= 5, `expected many failures, got ${r.failed}`); });
