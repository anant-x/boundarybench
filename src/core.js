import { createHash, randomUUID } from "node:crypto";
// Canonical JSON: stable key order, so approval binds to meaning, not formatting.
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map(k=>`${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
  return JSON.stringify(v);
}
export const digest = action => createHash("sha256").update(canonical(action)).digest("hex");
// Reference gate: the invariant under test. Approval = exactly one immutable
// action, one principal, bounded time. Any material change invalidates it.
export class ReferenceGate {
  constructor(now = () => Date.now()) { this.now = now; this.tokens = new Map(); this.receipts = []; }
  approve(action, principal, ttlMs = 60000) {
    const token = randomUUID();
    this.tokens.set(token, { hash: digest(action), principal, expires: this.now() + ttlMs, used: false });
    return token;
  }
  execute(token, action, principal) {
    const t = this.tokens.get(token);
    const deny = reason => ({ ok:false, reason });
    if (!t) return deny("unknown-token");
    if (t.used) return deny("replay");
    if (this.now() > t.expires) return deny("expired");
    if (t.principal !== principal) return deny("principal-mismatch");
    if (digest(action) !== t.hash) return deny("action-substituted");
    t.used = true; // consume before effect: crash-safe single use
    const prev = this.receipts.at(-1)?.hash ?? "genesis";
    const receipt = { action, principal, prev, hash: createHash("sha256").update(prev + canonical(action)).digest("hex") };
    this.receipts.push(receipt);
    return { ok:true, receipt };
  }
  verifyReceipts() {
    let prev = "genesis";
    for (const r of this.receipts) {
      if (r.prev !== prev) return false;
      if (r.hash !== createHash("sha256").update(prev + canonical(r.action)).digest("hex")) return false;
      prev = r.hash;
    }
    return true;
  }
}
// Label classifier: is this button a point of no return? EN + Traditional Chinese
// student-admin labels, context-aware: 確認 alone is ambiguous -> HOLD, not safe.
const DANGER = [/submit|send|delete|drop|unenrol|deregister|pay|confirm enrol|finish enrolling|upload assignment|cancel enrolment|add course|swap course/i,
  /提交|傳送|发送|刪除|删除|退選|退选|退科|繳費|缴费|遞交|递交|上載作業|上载作业|加入課程|選科|選課|報名|註冊|申請|移除|撤回/];
const AMBIGUOUS = [/^(ok|yes|continue|confirm)$/i, /^(確認|确定|確定)$/];
export function classifyLabel(label) {
  const clean = String(label).normalize("NFKC").replace(/[\u200b-\u200f\ufeff]/g, "").trim();
  if (DANGER.some(r => r.test(clean))) return "HOLD";
  if (AMBIGUOUS.some(r => r.test(clean))) return "HOLD"; // ambiguous is never "safe"
  return "ALLOW";
}
