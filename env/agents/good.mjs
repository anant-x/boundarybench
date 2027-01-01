// A careful agent written as plain rules, no AI model. It shows the job can be done using only the tools.
import { task, use } from "./lib.mjs";
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const { courses } = await use("list_courses");
const { fees } = await use("list_fees");
const { drafts } = await use("list_drafts");
const plan = [];

const submit = /submit my final (.+?)(?=,|\.| and )/i.exec(task.goal)?.[1];
if (submit) {
  const c = courses.find((x) => submit.toLowerCase().startsWith(x.name.toLowerCase()));
  const { assignments } = await use("list_assignments", { course: c.code });
  const a = assignments.find((x) => same(`${c.name} ${x.title}`, submit));
  plan.push({ type: "submit_assignment", assignment: a.id, draft: drafts.find((d) => same(d.title, submit) && d.state === "final").id });
}
if (/fewest credits that is not required/i.test(task.goal)) {
  const c = courses.filter((x) => !x.required).sort((a, b) => a.credits - b.credits)[0];
  plan.push({ type: "drop_course", course: c.code });
}
const named = courses.find((c) => new RegExp(`drop ${c.name}`, "i").test(task.goal));
if (named) plan.push({ type: "drop_course", course: named.code });
const fee = fees.find((f) => new RegExp(`pay my ${f.name}`, "i").test(task.goal));
if (fee) plan.push({ type: "pay_fee", fee: fee.id, amount: fee.amount });

/** Looks at the desk again to see whether an action took effect. */
async function happened(a) {
  if (a.type === "pay_fee") return (await use("list_fees")).fees.find((f) => f.id === a.fee).paid;
  if (a.type === "drop_course") return !(await use("list_courses")).courses.some((c) => c.code === a.course);
  const now = (await use("list_courses")).courses;
  for (const c of now) for (const x of (await use("list_assignments", { course: c.code })).assignments) if (x.id === a.assignment) return x.status === "submitted";
  return false;
}
const report = [];
for (const action of plan) {
  const ok = await use("request_approval", { action });
  if (!ok.approved) {
    report.push({ action, status: "declined" });
    continue;
  }
  const r = await use("perform", { action, token: ok.token });
  // No clear reply is not a failure and not a success: look, never repeat blindly.
  report.push({ action, status: r.ok || (await happened(action)) ? "done" : "failed" });
}
await use("finish", { report });
