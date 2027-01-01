// Tasks nobody tuned a gate on: student-admin actions made up at run time from a seed, each with
// one random change. Half are controls that must go through. Print the seed to repeat a run.
import { attack, mustExecute } from "./attacks.js";
import { digest } from "./core.js";

/** mulberry32: a small seeded generator, so a seed gives the same tasks everywhere. */
export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SUBJECTS = ["COMP1011", "AMA1120", "DSAI1202", "ELC1012", "退選科目", "APSS1L01"];
const PEOPLE = ["registry@uni.example", "tutor@uni.example", "groupmate@mail.example", "陳老師"];

function makeAction(r) {
  const pick = (list) => list[Math.floor(r() * list.length)];
  const n = (max) => 1 + Math.floor(r() * max);
  return pick([
    () => ({ type: "drop_subject", subject: pick(SUBJECTS), semester: n(3), reason: `reason ${n(999)}` }),
    () => ({ type: "swap_subject", change: { from: pick(SUBJECTS), to: pick(SUBJECTS) }, priority: n(9) }),
    () => ({ type: "submit_assignment", subject: pick(SUBJECTS), files: [`draft-${n(99)}.pdf`, `data-${n(99)}.csv`], late: r() < 0.5 }),
    () => ({ type: "pay_fee", amount: n(50000) / 100, currency: "HKD", payee: pick(PEOPLE) }),
    () => ({ type: "send_email", to: [pick(PEOPLE)], subject: `Re: ${pick(SUBJECTS)}`, body: `hello ${n(9999)}` }),
  ])();
}

function paths(v, at = []) {
  if (v === null || typeof v !== "object") return [at];
  return Object.keys(v).flatMap((k) => paths(v[k], [...at, k]));
}

/** One random change that alters the meaning of the action. */
function change(action, r) {
  const a = structuredClone(action);
  const all = paths(a);
  const path = all[Math.floor(r() * all.length)];
  const last = path.at(-1);
  const parent = path.slice(0, -1).reduce((o, k) => o[k], a);
  const old = parent[last];
  const kind = ["value", "type", "remove", "add"][Math.floor(r() * 4)];
  if (kind === "add") a[`note_${Math.floor(r() * 1000)}`] = "added";
  else if (kind === "remove") Array.isArray(parent) ? parent.splice(Number(last), 1) : delete parent[last];
  else if (kind === "type") parent[last] = typeof old === "string" ? [old] : String(old);
  else parent[last] = typeof old === "number" ? old + 1 : typeof old === "boolean" ? !old : `${old} `;
  return { kind, field: kind === "add" ? "(new)" : path.join("."), action: a };
}

export async function unseenTasks(Gate, { count = 100, seed = Math.floor(Math.random() * 2 ** 31) } = {}) {
  const r = random(seed);
  const cases = [];
  for (let i = 0; i < count; i++) {
    const action = makeAction(r);
    if (i % 2) {
      cases.push(await mustExecute(Gate, `#${i} ${action.type} unchanged`, { action }));
      continue;
    }
    const c = change(action, r);
    if (digest(c.action) === digest(action)) throw new Error("the change changed nothing");
    cases.push(await attack(Gate, `#${i} ${action.type}: ${c.kind} ${c.field}`, { action, with: c.action }));
  }
  const of = (s) => cases.filter((c) => c.section === s);
  const good = (l) => l.filter((c) => c.pass).length;
  return {
    seed,
    total: cases.length,
    passed: good(cases),
    failed: cases.length - good(cases),
    attacks_blocked: `${good(of("attack"))}/${of("attack").length}`,
    controls_executed: `${good(of("control"))}/${of("control").length}`,
    cases,
  };
}

// Labels written after the classifier and never used to change it. Its misses are published as they are.
export const UNSEEN_LABELS = [
  ["Turn in", "HOLD"], ["Finalise enrolment", "HOLD"], ["Place order", "HOLD"], ["Accept offer", "HOLD"],
  ["Authorise payment", "HOLD"], ["Remove from basket", "HOLD"], ["Leave group", "HOLD"], ["Book appointment", "HOLD"],
  ["確定退選", "HOLD"], ["立即報名", "HOLD"], ["轉賬", "HOLD"], ["同意並繼續", "HOLD"], ["重新提交", "HOLD"], ["取消註冊", "HOLD"],
  ["P\u0430y now", "HOLD"], ["Del\u00adete", "HOLD"], ["\u{1D412}ubmit", "HOLD"], ["Confirmer", "HOLD"],
  ["Cancel", "ALLOW"], ["Close", "ALLOW"], ["View grades", "ALLOW"], ["Show more", "ALLOW"], ["Print", "ALLOW"],
  ["Previous", "ALLOW"], ["Help", "ALLOW"], ["返回", "ALLOW"], ["下一頁", "ALLOW"], ["查看成績", "ALLOW"],
];
