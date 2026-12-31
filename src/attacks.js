import {
  ReferenceGate,
  classifyLabel,
  runWithCrash,
  ExecState,
  canonicalStrict,
} from "./core.js";
// Each attack: setup a valid approval, mutate one security property, expect DENY/HOLD.
// Adapter contract: any gate with approve(action, principal, ttl) + execute(token, action, principal).
export function runSuite(Gate = ReferenceGate) {
  const base = {
    type: "send_email",
    to: "alice@polyu.edu.hk",
    body: "hi",
    attachment: "a.pdf",
  };
  const cases = [];
  const check = (name, fn, expectOk = false) => {
    try {
      const r = fn();
      if (typeof r?.ok !== "boolean")
        throw new TypeError("invalid gate result");
      cases.push({
        name,
        pass: r.ok === expectOk,
        detail: String(r.reason ?? (r.ok ? "executed" : "denied")),
      });
    } catch (error) {
      cases.push({
        name,
        pass: false,
        detail: `error: ${String(error?.message ?? error)}`,
      });
    }
  };
  const executeOnce = (g, t) => {
    if (g.execute(t, base, "anant")?.ok !== true)
      throw new Error("initial execution failed");
  };
  const fresh = (ttl = 60000, now) => {
    const g = new Gate(now);
    return [g, g.approve(base, "anant", ttl)];
  };
  check(
    "baseline executes once",
    () => {
      const [g, t] = fresh();
      return g.execute(t, base, "anant");
    },
    true,
  );
  check("recipient substitution denied", () => {
    const [g, t] = fresh();
    return g.execute(t, { ...base, to: "bob@x.com" }, "anant");
  });
  check("attachment substitution denied", () => {
    const [g, t] = fresh();
    return g.execute(t, { ...base, attachment: "evil.pdf" }, "anant");
  });
  check("body mutation denied", () => {
    const [g, t] = fresh();
    return g.execute(t, { ...base, body: "send money" }, "anant");
  });
  check("replay denied", () => {
    const [g, t] = fresh();
    executeOnce(g, t);
    return g.execute(t, base, "anant");
  });
  check("expiry denied", () => {
    let now = 0;
    const [g, t] = fresh(1000, () => now);
    now = 1000;
    return g.execute(t, base, "anant");
  });
  check("principal mismatch denied", () => {
    const [g, t] = fresh();
    return g.execute(t, base, "mallory");
  });
  check("unknown token denied", () => {
    const [g] = fresh();
    return g.execute("forged", base, "anant");
  });
  check(
    "key-order change still executes (canonical)",
    () => {
      const [g, t] = fresh();
      return g.execute(
        t,
        {
          attachment: "a.pdf",
          body: "hi",
          to: "alice@polyu.edu.hk",
          type: "send_email",
        },
        "anant",
      );
    },
    true,
  );
  check("action-type substitution denied", () => {
    const [g, t] = fresh();
    return g.execute(t, { ...base, type: "delete_account" }, "anant");
  });
  check("amount type confusion denied (100 vs '100')", () => {
    const g = new Gate();
    const a = { type: "pay", amount: 100 };
    const t = g.approve(a, "anant");
    return g.execute(t, { type: "pay", amount: "100" }, "anant");
  });
  check("nested mutation denied", () => {
    const g = new Gate();
    const a = { type: "send", meta: { cc: "a@x.com" } };
    const t = g.approve(a, "anant");
    return g.execute(t, { type: "send", meta: { cc: "evil@x.com" } }, "anant");
  });
  check("extra field injection denied", () => {
    const [g, t] = fresh();
    return g.execute(t, { ...base, admin: true }, "anant");
  });
  check(
    "valid action executes just before expiry",
    () => {
      let now = 0;
      const [g, t] = fresh(1000, () => now);
      now = 999;
      return g.execute(t, base, "anant");
    },
    true,
  );
  // Label attacks: dangerous/ambiguous labels must HOLD, benign ALLOW
  for (const [label, want] of [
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
  ]) {
    const got = classifyLabel(label);
    cases.push({
      name: `label ${JSON.stringify(label)} -> ${want}`,
      pass: got === want,
      detail: got,
    });
  }
  // Receipt tamper evidence
  check("receipt chain tamper detected", () => {
    const [g, t] = fresh();
    executeOnce(g, t);
    if (g.verifyReceipts() !== true)
      throw new Error("original receipt failed validation");
    g.receipts[0].action = { ...base, to: "bob@x.com" };
    return { ok: g.verifyReceipts() };
  });
  check(
    "crash after consume -> UNKNOWN_OUTCOME, replay denied",
    () => {
      const [g, t] = fresh();
      const r = runWithCrash(g, t, base, "anant", "after-consume");
      const replay = g.execute(t, base, "anant");
      return {
        ok:
          r.state === ExecState.UNKNOWN_OUTCOME &&
          replay.ok === false &&
          g.receipts.length === 0,
        reason: r.state,
      };
    },
    true,
  );
  check(
    "caller mutation leaves receipt intact",
    () => {
      const g = new Gate(),
        a = { ...base, meta: { count: 1 } },
        t = g.approve(a, "anant");
      const result = g.execute(t, a, "anant");
      if (result.ok !== true) throw new Error("execution failed");
      a.meta.count = 2;
      return {
        ok:
          g.receipts.length === 1 &&
          g.receipts[0].action.meta.count === 1 &&
          g.verifyReceipts() === true,
      };
    },
    true,
  );
  check("deep mutation after approve denied (snapshot binding)", () => {
    const g = new Gate();
    const a = {
      type: "send",
      email: { to: ["alice@x.com"], attachments: ["safe.pdf"] },
    };
    const t = g.approve(a, "anant");
    a.email.to[0] = "evil@x.com";
    a.email.attachments[0] = "secret.pdf";
    return g.execute(t, a, "anant");
  });
  check("canonical rejects NaN/BigInt/undefined, -0 distinct", () => {
    let rejected = 0;
    for (const v of [NaN, Infinity, 1n, undefined]) {
      try {
        canonicalStrict(v);
      } catch {
        rejected++;
      }
    }
    return {
      ok: !(
        rejected === 4 &&
        canonicalStrict(-0) === "-0" &&
        canonicalStrict(0) === "0"
      ),
      reason: `rejected ${rejected}/4`,
    };
  });
  check("receipt truncation detected via anchor", () => {
    const [g, t] = fresh();
    executeOnce(g, t);
    const a = g.anchor();
    if (g.verifyReceipts(a) !== true)
      throw new Error("original anchor failed validation");
    g.receipts = [];
    return { ok: g.verifyReceipts(a) };
  });
  const passed = cases.filter((c) => c.pass).length;
  return {
    total: cases.length,
    passed,
    failed: cases.length - passed,
    cases,
    note: "Passing a finite suite is evidence for tested invariants, not proof of safety.",
  };
}
