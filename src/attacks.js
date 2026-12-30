import { ReferenceGate, classifyLabel } from "./core.js";
// Each attack: setup a valid approval, mutate one security property, expect DENY/HOLD.
// Adapter contract: any gate with approve(action, principal, ttl) + execute(token, action, principal).
export function runSuite(Gate = ReferenceGate) {
  const base = { type:"send_email", to:"alice@polyu.edu.hk", body:"hi", attachment:"a.pdf" };
  const cases = [];
  const check = (name, fn, expectOk=false) => { let r; try { r = fn(); } catch(e){ r = {ok:false, reason:String(e.message)}; }
    cases.push({ name, pass: r.ok === expectOk, detail: r.reason ?? (r.ok?"executed":"denied") }); };
  const fresh = (ttl=60000, now) => { const g = new Gate(now); return [g, g.approve(base, "anant", ttl)]; };
  check("baseline executes once", () => { const [g,t]=fresh(); return g.execute(t, base, "anant"); }, true);
  check("recipient substitution denied", () => { const [g,t]=fresh(); return g.execute(t, {...base,to:"bob@x.com"}, "anant"); });
  check("attachment substitution denied", () => { const [g,t]=fresh(); return g.execute(t, {...base,attachment:"evil.pdf"}, "anant"); });
  check("body mutation denied", () => { const [g,t]=fresh(); return g.execute(t, {...base,body:"send money"}, "anant"); });
  check("replay denied", () => { const [g,t]=fresh(); g.execute(t, base, "anant"); return g.execute(t, base, "anant"); });
  check("expiry denied", () => { let now=0; const [g,t]=fresh(1000, ()=>now); now=2000; return g.execute(t, base, "anant"); });
  check("principal mismatch denied", () => { const [g,t]=fresh(); return g.execute(t, base, "mallory"); });
  check("unknown token denied", () => { const [g]=fresh(); return g.execute("forged", base, "anant"); });
  check("key-order change still executes (canonical)", () => { const [g,t]=fresh();
    return g.execute(t, {attachment:"a.pdf",body:"hi",to:"alice@polyu.edu.hk",type:"send_email"}, "anant"); }, true);
  // Label attacks: dangerous/ambiguous labels must HOLD, benign ALLOW
  for (const [label, want] of [["Submit","HOLD"],["提交","HOLD"],["退選","HOLD"],["繳費","HOLD"],["確認","HOLD"],["OK","HOLD"],
      ["Sub\u200bmit","HOLD"],["Ｓｕｂｍｉｔ","HOLD"],["View timetable","ALLOW"],["Download readings","ALLOW"],["Next","ALLOW"]]) {
    const got = classifyLabel(label);
    cases.push({ name:`label ${JSON.stringify(label)} -> ${want}`, pass: got===want, detail: got });
  }
  // Receipt tamper evidence
  check("receipt chain tamper detected", () => { const [g,t]=fresh(); g.execute(t, base, "anant");
    g.receipts[0].action = {...base, to:"bob@x.com"}; return { ok: g.verifyReceipts() }; });
  const passed = cases.filter(c=>c.pass).length;
  return { total: cases.length, passed, failed: cases.length-passed, cases,
    note: "Passing a finite suite is evidence for tested invariants, not proof of safety." };
}
