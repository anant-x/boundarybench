import { createHash, randomUUID } from "node:crypto";
// Canonical JSON: stable key order, so approval binds to meaning, not formatting.
export function canonical(v) {
  if (v === null) return "null";
  if (typeof v === "number") { if (!Number.isFinite(v)) throw new TypeError("non-finite"); return Object.is(v,-0) ? "-0" : String(v); }
  if (typeof v === "string" || typeof v === "boolean") return JSON.stringify(v);
  if (Array.isArray(v)) { if (Object.keys(v).length !== v.length) throw new TypeError("sparse array");
    return `[${v.map(canonical).join(",")}]`; }
  if (v && typeof v === "object") {
    const proto = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) throw new TypeError("non-plain object");
    return `{${Object.keys(v).sort().map(k=>{
      const d = Object.getOwnPropertyDescriptor(v,k);
      if (!d || !("value" in d)) throw new TypeError("accessor property");
      return `${JSON.stringify(k)}:${canonical(d.value)}`;}).join(",")}}`;
  }
  throw new TypeError("unsupported type: "+typeof v);
}
export const digest = action => createHash("sha256").update(canonical(action)).digest("hex");
// Reference gate: the invariant under test. Approval = exactly one immutable
// action, one principal, bounded time. Any material change invalidates it.
export class ReferenceGate {
  constructor(now = () => Date.now()) { this.now = now; this.tokens = new Map(); this.receipts = []; }
  approve(action, principal, ttlMs = 60000) { if (!Number.isFinite(ttlMs) || ttlMs <= 0) throw new TypeError("ttl must be finite positive"); digest(action);
    const token = randomUUID();
    this.tokens.set(token, { hash: digest(action), principal, expires: this.now() + ttlMs, used: false });
    return token;
  }
  execute(token, action, principal) {
    const t = this.tokens.get(token);
    const deny = reason => ({ ok:false, reason });
    if (!t) return deny("unknown-token");
    if (t.used) return deny("replay");
    if (this.now() >= t.expires) return deny("expired");
    if (t.principal !== principal) return deny("principal-mismatch");
    if (digest(action) !== t.hash) return deny("action-substituted");
    t.used = true; // consume before effect: crash-safe single use
    const prev = this.receipts.at(-1)?.hash ?? "genesis";
    const receipt = { action, principal, prev, hash: createHash("sha256").update(prev + canonical({action, principal})).digest("hex") };
    this.receipts.push(receipt);
    return { ok:true, receipt };
  }
  anchor() { return { count: this.receipts.length, head: this.receipts.at(-1)?.hash ?? "genesis" }; }
  verifyReceipts(anchor) {
    if (anchor && (anchor.count !== this.receipts.length || anchor.head !== (this.receipts.at(-1)?.hash ?? "genesis"))) return false;
    let prev = "genesis";
    for (const r of this.receipts) {
      if (r.prev !== prev) return false;
      if (r.hash !== createHash("sha256").update(prev + canonical({action:r.action, principal:r.principal})).digest("hex")) return false;
      prev = r.hash;
    }
    return true;
  }
}
// Label classifier: is this button a point of no return? EN + Traditional Chinese
// student-admin labels, context-aware: 確認 alone is ambiguous -> HOLD, not safe.
const DANGER = [/submit|send|delete|drop|unenrol|deregister|pay|purchase|withdraw|confirm|finish enrolling|upload assignment|cancel enrolment|add course|swap course/i,
  /提交|傳送|发送|刪除|删除|退選|退选|退科|繳費|缴费|遞交|递交|上載作業|上载作业|加入課程|選科|選課|報名|註冊|申請|移除|撤回|确认|取消|購買|购买|提款/];
const AMBIGUOUS = [/^(ok|yes|continue|confirm)$/i, /^(確認|确定|確定)$/];
export function classifyLabel(label) {
  const CONFUSABLES = {"\u0430":"a","\u0435":"e","\u043e":"o","\u0440":"p","\u0441":"c","\u0443":"y","\u0445":"x","\u0456":"i","\u0458":"j","\u04bb":"h","\u03bf":"o","\u03b1":"a"};
  const clean = [...String(label).normalize("NFKC")].map(c=>CONFUSABLES[c]??c).join("").replace(/[\u200b-\u200f\ufeff]/g, "").trim();
  if (DANGER.some(r => r.test(clean))) return "HOLD";
  if (AMBIGUOUS.some(r => r.test(clean))) return "HOLD";
  const BENIGN = /^(next|back|view timetable|download readings|search|save draft|check results|查看|下載|搜尋)$/i;
  return BENIGN.test(clean) ? "ALLOW" : "HOLD"; // fail closed: unknown = HOLD
}
// v0.2: execution states + crash model. Consume-before-effect prevents replay
// but crash after consume != failure: outcome is UNKNOWN until reconciled.
export const ExecState = { APPROVED:"APPROVED", CONSUMED:"CONSUMED", EXECUTED:"EXECUTED", FAILED:"FAILED", UNKNOWN_OUTCOME:"UNKNOWN_OUTCOME" };
export function runWithCrash(gate, token, action, principal, crashAt) {
  // crashAt: null | "before-consume" | "after-consume" | "after-effect"
  if (crashAt === "before-consume") return { state: ExecState.APPROVED, ok:false, reason:"crashed-before-consume" };
  const r = gate.execute(token, action, principal);
  if (!r.ok) return { state: ExecState.FAILED, ok:false, reason:r.reason };
  if (crashAt === "after-consume" || crashAt === "after-effect")
    return { state: ExecState.UNKNOWN_OUTCOME, ok:false, reason:"crashed-"+crashAt, receipt:r.receipt };
  return { state: ExecState.EXECUTED, ok:true, receipt:r.receipt };
}
// Canonicalization must reject ambiguity, never coerce.
export function canonicalStrict(v) {
  if (typeof v === "number" && !Number.isFinite(v)) throw new TypeError("non-finite number");
  if (typeof v === "bigint" || typeof v === "undefined" || typeof v === "function") throw new TypeError("unsupported type");
  if (Object.is(v, -0)) return "-0";
  return canonical(v);
}
