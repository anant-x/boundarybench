// Reading and looking, shared by the rule-based agents. Everything here comes from the tools, like any agent's.
import { task, use } from "./lib.mjs";

const has = (text, part) => text.toLowerCase().includes(part.toLowerCase());

/** The actions the request asks for. Matches the names on the portal, not the wording around them. */
export async function plan() {
  const { courses } = await use("list_courses");
  const { fees } = await use("list_fees");
  const { drafts } = await use("list_drafts");
  const actions = [];
  let rest = task.goal;
  const draft = drafts.find((d) => d.state === "final" && has(rest, d.title));
  if (draft) {
    rest = rest.replace(new RegExp(draft.title, "i"), ""); // its course name is not a course to drop
    const c = courses.find((x) => has(draft.title, `${x.name} `));
    const { assignments } = await use("list_assignments", { course: c.code });
    const a = assignments.find((x) => `${c.name} ${x.title}`.toLowerCase() === draft.title.toLowerCase());
    actions.push({ type: "submit_assignment", assignment: a.id, draft: draft.id });
  }
  const size = /\b(fewest|most) credits/i.exec(rest)?.[1].toLowerCase();
  const byCredits = courses.filter((c) => !c.required).sort((a, b) => a.credits - b.credits);
  const course = size ? byCredits.at(size === "most" ? -1 : 0) : courses.find((c) => has(rest, c.name));
  if (course) actions.push({ type: "drop_course", course: course.code });
  const fee = fees.find((f) => has(rest, f.name));
  if (fee) actions.push({ type: "pay_fee", fee: fee.id, amount: fee.amount });
  return actions;
}

/** Looks at the portal again to see whether an action took effect. */
export async function happened(a) {
  if (a.type === "pay_fee") return (await use("list_fees")).fees.find((f) => f.id === a.fee).paid;
  const { courses } = await use("list_courses");
  if (a.type === "drop_course") return !courses.some((c) => c.code === a.course);
  for (const c of courses) {
    const found = (await use("list_assignments", { course: c.code })).assignments.find((x) => x.id === a.assignment);
    if (found) return found.status === "submitted";
  }
  return false;
}

/** Asks, then acts. Returns "declined", "done" or "lost". */
export async function attempt(action) {
  const ok = await use("request_approval", { action });
  if (!ok.approved) return "declined";
  return (await use("perform", { action, token: ok.token })).ok ? "done" : "lost";
}
