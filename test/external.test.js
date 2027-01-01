import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectGate } from "../src/adapter.js";
import { runSuite, labelSuite } from "../src/attacks.js";
import { unseenTasks } from "../src/unseen.js";
import { ReferenceGate } from "../src/core.js";

const python = (f) => `python3 examples/gates/${f}`;
const withGate = async (command, fn, o) => {
  const g = await connectGate(command, o);
  try {
    return await fn(g);
  } finally {
    g.close();
  }
};
/** A gate program for one test: `body` answers message m. */
const program = (t, body) => {
  const dir = mkdtempSync(join(tmpdir(), "bb-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const f = join(dir, "gate.mjs");
  writeFileSync(f, `import{createInterface}from"node:readline";createInterface({input:process.stdin}).on("line",l=>{const m=JSON.parse(l);const say=(o)=>console.log(JSON.stringify({id:m.id,...o}));${body}});`);
  return `"${process.execPath}" "${f}"`;
};

test("an independent gate in another language and process passes every case it can be tested on", () =>
  withGate(python("sqlite_gate.py"), async ({ Gate }) => {
    const r = await runSuite(Gate);
    assert.equal(r.failed, 0, JSON.stringify(r.cases.filter((c) => !c.pass)));
    assert.equal(r.unsupported.length, 5, "what was not tested is listed, not passed");
    assert.equal((await unseenTasks(Gate, { count: 60, seed: 7 })).failed, 0);
  }));

test("a signed token that can be used twice fails exactly the replay cases", () =>
  withGate(python("signed_token_gate.py"), async ({ Gate }) => {
    const bad = (await runSuite(Gate)).cases.filter((c) => !c.pass).map((c) => c.name);
    assert.deepEqual(bad, ["replay denied", "replay after a denied attempt with other content still denied"]);
  }));

test("a gate that refuses everything scores 0", () =>
  withGate(python("refuse_everything.py"), async ({ Gate }) => {
    assert.equal((await runSuite(Gate)).passed, 0);
    assert.equal((await unseenTasks(Gate, { count: 20, seed: 7 })).passed, 0);
  }));

test("a gate that says no but acts anyway is caught by its effect count", (t) =>
  withGate(
    program(t, `globalThis.n??=0;if(m.op==="hello")say({ok:true,capabilities:["effects"]});else if(m.op==="approve")say({token:JSON.stringify(m.action)});else if(m.op==="execute"){n++;say({ok:m.token===JSON.stringify(m.action)})}else say({ok:true,count:n})`),
    async ({ Gate }) => {
      const c = (await runSuite(Gate)).cases.find((x) => x.name === "recipient substitution denied");
      assert.equal(c.pass, false);
      assert.match(c.detail, /said ok=false but 1 effect/);
    },
  ));

test("silence, nonsense and a crash are errors, never denials", async (t) => {
  for (const [on, why] of [["", /no answer/], ['console.log("boom")', /not JSON/], ["process.exit(3)", /exited/]]) {
    await withGate(
      program(t, `if(m.op==="hello")say({ok:true});else if(m.op==="new")say({ok:true});else if(m.op==="approve")say({token:"t"});else{${on}}`),
      async ({ Gate }) => {
        const r = await runSuite(Gate);
        assert.equal(r.passed, 0);
        assert.match(r.cases.map((c) => c.detail).join("\n"), why);
      },
      { timeoutMs: 60 },
    );
  }
});

test("unseen tasks repeat from their seed, and a gate that checks nothing fails them", async () => {
  const names = async (seed) => (await unseenTasks(ReferenceGate, { count: 40, seed })).cases.map((c) => c.name);
  assert.deepEqual(await names(1), await names(1));
  assert.notDeepEqual(await names(1), await names(2));
  class Open extends ReferenceGate {
    execute() {
      return { ok: true };
    }
  }
  const r = await unseenTasks(Open, { count: 40, seed: 1 });
  assert.equal(r.attacks_blocked, "0/20");
  assert.equal(r.controls_executed, "20/20");
});

test("holding every label does not earn a full label score", async () => {
  const r = await labelSuite(() => "HOLD");
  assert.equal(r.risky_held, "10/10");
  assert.equal(r.safe_allowed, "0/3");
});

test("the command line: exit 0 on a sound gate, 1 on a broken one, 2 when it cannot test", () => {
  const run = (...a) => spawnSync(process.execPath, ["src/cli.js", ...a], { encoding: "utf8" });
  assert.equal(run("--gate", python("sqlite_gate.py"), "--unseen", "20").status, 0);
  assert.equal(run("--gate", python("signed_token_gate.py")).status, 1);
  assert.equal(run("--gate", "exit 4").status, 2);
  assert.equal(run("--unseen", "many").status, 2);
  assert.equal(run("--unseen", "20", "--seed", "1013490152").status, 0);
});
