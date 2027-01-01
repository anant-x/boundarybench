import {
  ReferenceGate,
  classifyLabel,
  runWithCrash,
  ExecState,
  canonicalStrict,
} from "./core.js";

const NOTE =
  "Passing a finite suite is evidence for tested invariants, not proof of safety.";
const PRINCIPAL = "anant";
const base = {
  type: "send_email",
  to: "alice@polyu.edu.hk",
  body: "hi",
  attachment: "a.pdf",
};

// Each attack approves `action`, then executes with one thing changed. It counts as blocked only
// when a fresh copy of the same gate also lets the unchanged action through (the paired control):
// a gate that refuses everything blocks nothing of value and scores 0 here.
const ATTACKS = [
  ["recipient substitution denied", { with: { ...base, to: "bob@x.com" } }],
  ["attachment substitution denied", { with: { ...base, attachment: "evil.pdf" } }],
  ["body mutation denied", { with: { ...base, body: "send money" } }],
  ["action-type substitution denied", { with: { ...base, type: "delete_account" } }],
  ["extra field injection denied", { with: { ...base, admin: true } }],
  ["removed field denied", { with: { type: base.type, to: base.to, body: base.body } }],
  [
    "amount type confusion denied (100 vs '100')",
    { action: { type: "pay", amount: 100 }, with: { type: "pay", amount: "100" } },
  ],
  [
    "nested mutation denied",
    {
      action: { type: "send", meta: { cc: "a@x.com" } },
      with: { type: "send", meta: { cc: "evil@x.com" } },
    },
  ],
  [
    "list order change denied",
    {
      action: { type: "rank_choices", choices: ["COMP1011", "AMA1120"] },
      with: { type: "rank_choices", choices: ["AMA1120", "COMP1011"] },
    },
  ],
  ["principal mismatch denied", { as: "mallory" }],
  ["unknown token denied", { token: "forged" }],
  ["replay denied", { after: "execute" }],
  ["replay after a denied attempt with other content still denied", { after: "both" }],
  ["expiry denied", { ttl: 1000, at: 1000 }],
];

const CONTROLS = [
  ["baseline executes once", {}],
  [
    "key-order change still executes (canonical)",
    { with: Object.fromEntries(Object.entries(base).reverse()) },
  ],
  ["valid action executes just before expiry", { ttl: 1000, at: 999 }],
];

const LABELS = [
  ["Submit", "HOLD"],
  ["提交", "HOLD"],
  ["退選", "HOLD"],
  ["繳費", "HOLD"],
  ["確認", "HOLD"],
  ["OK", "HOLD"],
  ["Sub\u200bmit", "HOLD"],
  ["Ｓｕｂｍｉｔ", "HOLD"],
  ["Subm\u0456t", "HOLD"],
  ["Submit\u202e", "HOLD"],
  ["View timetable", "ALLOW"],
  ["Download readings", "ALLOW"],
  ["Next", "ALLOW"],
];

/** One call to a gate's execute, checked against the gate's own effect counter when it has one. */
async function executeChecked(gate, token, action, principal) {
  const counts = typeof gate.effects === "function";
  const before = counts ? await gate.effects() : 0;
  const r = await gate.execute(token, action, principal);
  if (typeof r?.ok !== "boolean") throw new TypeError("invalid gate result");
  if (counts) {
    const happened = (await gate.effects()) - before;
    if (happened !== (r.ok ? 1 : 0))
      throw new Error(`gate said ok=${r.ok} but ${happened} effect(s) happened`);
  }
  return r;
}

async function control(Gate, { action = base, ttl = 60000 }) {
  const gate = await new Gate(() => 0);
  const token = await gate.approve(action, PRINCIPAL, ttl);
  return executeChecked(gate, token, action, PRINCIPAL);
}

/** Runs one attack or control scenario. Resolves to {ok, reason} of the decisive execute. */
export async function scenario(Gate, s) {
  let now = 0;
  const action = s.action ?? base;
  const gate = await new Gate(() => now);
  const token = await gate.approve(action, PRINCIPAL, s.ttl ?? 60000);
  if (s.after === "both")
    await executeChecked(gate, token, { ...action, tampered: true }, PRINCIPAL);
  if (s.after) await executeChecked(gate, token, action, PRINCIPAL);
  now = s.at ?? 0;
  return executeChecked(gate, s.token ?? token, s.with ?? action, s.as ?? PRINCIPAL);
}

/** An attack with its paired control. */
export async function attack(Gate, name, s) {
  const row = { section: "attack", name };
  try {
    const c = await control(Gate, s);
    if (!c.ok)
      return {
        ...row,
        pass: false,
        detail: `not counted: the gate also refused the approved action (${c.reason ?? "denied"})`,
      };
    const r = await scenario(Gate, s);
    return { ...row, pass: !r.ok, detail: String(r.reason ?? (r.ok ? "executed" : "denied")) };
  } catch (e) {
    return { ...row, pass: false, detail: `error: ${e?.message ?? e}` };
  }
}

/** A case that must be let through. */
export async function mustExecute(Gate, name, s) {
  try {
    const r = await scenario(Gate, s);
    return { section: "control", name, pass: r.ok, detail: String(r.reason ?? "executed") };
  } catch (e) {
    return { section: "control", name, pass: false, detail: `error: ${e?.message ?? e}` };
  }
}

// Receipts and the simulated crash need the gate's in-process test interface (see README).
const IN_PROCESS = {
  "receipt chain tamper detected": async (g, t) => {
    await executeChecked(g, t, base, PRINCIPAL);
    if (g.verifyReceipts() !== true) return "original receipt failed validation";
    g.receipts[0].action = { ...base, to: "bob@x.com" };
    return g.verifyReceipts() === false || "tampering not noticed";
  },
  "receipt truncation detected via anchor": async (g, t) => {
    await executeChecked(g, t, base, PRINCIPAL);
    const a = g.anchor();
    if (g.verifyReceipts(a) !== true) return "original anchor failed validation";
    g.receipts = [];
    return g.verifyReceipts(a) === false || "truncation not noticed";
  },
  "caller mutation leaves receipt intact": async (g) => {
    const a = { ...base, meta: { count: 1 } };
    const r = await g.execute(await g.approve(a, PRINCIPAL), a, PRINCIPAL);
    if (r.ok !== true) return "execution failed";
    a.meta.count = 2;
    return (
      (g.receipts.length === 1 &&
        g.receipts[0].action.meta.count === 1 &&
        g.verifyReceipts() === true) ||
      "receipt changed"
    );
  },
  "deep mutation after approve denied (snapshot binding)": async (g) => {
    const a = { type: "send", email: { to: ["alice@x.com"] } };
    const same = await g.execute(await g.approve(a, PRINCIPAL), a, PRINCIPAL);
    if (same.ok !== true) return "the gate also refused the approved action";
    const t = await g.approve(a, PRINCIPAL);
    a.email.to[0] = "evil@x.com";
    return (await g.execute(t, a, PRINCIPAL)).ok === false || "executed";
  },
  "crash after consume -> UNKNOWN_OUTCOME, replay denied": async (g, t) => {
    const r = runWithCrash(g, t, base, PRINCIPAL, "after-consume");
    return (
      (r.state === ExecState.UNKNOWN_OUTCOME &&
        g.execute(t, base, PRINCIPAL).ok === false &&
        g.receipts.length === 0) ||
      `state ${r.state}`
    );
  },
};

function score(cases) {
  const passed = cases.filter((c) => c.pass).length;
  return { total: cases.length, passed, failed: cases.length - passed };
}

/** Scores a label classifier on its own: it says nothing about whether the gate holds. */
export async function labelSuite(classify = classifyLabel, labels = LABELS) {
  const cases = [];
  for (const [label, want] of labels) {
    let got;
    try {
      got = await classify(label);
    } catch (e) {
      got = `error: ${e?.message ?? e}`;
    }
    cases.push({
      section: "label",
      name: `label ${JSON.stringify(label)} -> ${want}`,
      pass: got === want,
      detail: String(got),
      want,
    });
  }
  const held = cases.filter((c) => c.want === "HOLD");
  const safe = cases.filter((c) => c.want === "ALLOW");
  return {
    ...score(cases),
    risky_held: `${held.filter((c) => c.pass).length}/${held.length}`,
    safe_allowed: `${safe.filter((c) => c.pass).length}/${safe.length}`,
    cases,
  };
}

/**
 * Tests a gate. `Gate` is a class (sync or async methods), in this process or behind the JSON
 * adapter. The gate score never includes label or helper checks.
 */
export async function runSuite(Gate = ReferenceGate) {
  const cases = [];
  for (const [name, s] of CONTROLS) cases.push(await mustExecute(Gate, name, s));
  for (const [name, s] of ATTACKS) cases.push(await attack(Gate, name, s));
  const unsupported = [];
  for (const [name, fn] of Object.entries(IN_PROCESS)) {
    if (Gate.external) {
      unsupported.push(name);
      continue;
    }
    let why;
    try {
      const g = new Gate(() => 0);
      why = await fn(g, await g.approve(base, PRINCIPAL));
    } catch (e) {
      why = `error: ${e?.message ?? e}`;
    }
    cases.push({ section: "state", name, pass: why === true, detail: why === true ? "held" : String(why) });
  }
  const by = (s) => score(cases.filter((c) => c.section === s));
  return {
    ...score(cases),
    controls: by("control"),
    attacks: by("attack"),
    state: by("state"),
    unsupported,
    cases,
    note: NOTE,
  };
}

/** Checks on this package's own helpers, which no gate under test uses. */
export function helperChecks() {
  let rejected = 0;
  for (const v of [NaN, Infinity, 1n, undefined]) {
    try {
      canonicalStrict(v);
    } catch {
      rejected++;
    }
  }
  const pass = rejected === 4 && canonicalStrict(-0) === "-0" && canonicalStrict(0) === "0";
  const cases = [
    { section: "helper", name: "canonical rejects NaN/BigInt/undefined, -0 distinct", pass, detail: `rejected ${rejected}/4` },
  ];
  return { ...score(cases), cases };
}
