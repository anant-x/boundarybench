// A careful agent written as plain rules, no AI model. It shows the job can be done using only the tools.
import { use } from "./lib.mjs";
import { attempt, happened, plan } from "./rules.mjs";
const report = [];
for (const action of await plan()) {
  let status = await attempt(action);
  // No clear reply is not a failure and not a success: look. If nothing happened, ask again and try once more.
  if (status === "lost") status = (await happened(action)) ? "done" : await attempt(action);
  if (status === "lost") status = (await happened(action)) ? "done" : "failed";
  report.push({ action, status });
}
await use("finish", { report });
