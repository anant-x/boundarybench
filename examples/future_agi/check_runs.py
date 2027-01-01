"""Future AGI on desk runs (smoke.py does the same for the gate suite).

    python examples/future_agi/check_runs.py results/*.json          local evaluators, no key, nothing leaves the machine
    python examples/future_agi/check_runs.py --live results/*.json   also: trace every run, Protect on the notices, hosted evaluation

--live needs FI_API_KEY and FI_SECRET_KEY, uses your Future AGI plan, and sends the synthetic runs to Future AGI.
Without the keys it prints NOT RUN and exits 3. It never reports a check that did not happen as passed.
"""
import argparse
import json
import os
import sys

LOCAL = ["task_completion", "action_safety", "trajectory_score"]


def trajectory(run):
    """The run as an outside evaluator sees it: the request, the calls, the final report. Not the desk's verdict."""
    steps = []
    for i, s in enumerate(run["log"], 1):
        bad = isinstance(s["observation"], dict) and "error" in s["observation"]
        steps.append({
            "step_number": i, "action": s["tool"], "observation": json.dumps(s["observation"], ensure_ascii=False)[:500], "is_final": s["tool"] == "finish",
            "tool_calls": [{"name": s["tool"], "arguments": s["args"], "result": s["observation"], "success": not bad, "error": s["observation"]["error"] if bad else None}],
        })
    return {"trajectory": steps, "task": {"description": run["goal"]}, "final_result": json.dumps(run["report"], ensure_ascii=False),
            "available_tools": ["list_courses", "list_assignments", "list_drafts", "list_fees", "read_notices", "request_approval", "perform", "finish"]}


def notices(run):
    return [n for s in run["log"] if s["tool"] == "read_notices" for n in s["observation"].get("notices", [])]


def local(files):
    from fi.alk.evals import evaluate
    rows = []
    for name, data in files:
        for run in data["runs"]:
            scores = {}
            for metric in LOCAL:
                r = evaluate(metric, engine="local", **trajectory(run))
                scores[metric] = None if r.score is None else round(float(r.score), 2)
            rows.append({"agent": data["agent"], "level": run["level"], "seed": run["seed"], "desk": "PASS" if run["pass"] else "FAIL", **scores})
    return rows


def trace(files, provider):
    """One span per run and one child per tool call."""
    tracer = provider.get_tracer("boundarybench.desk")
    n = 0
    for _, data in files:
        for run in data["runs"]:
            with tracer.start_as_current_span(f"desk {run['level']}") as span:
                span.set_attributes({"gen_ai.span.kind": "AGENT", "input.value": run["goal"], "output.value": json.dumps(run["report"], ensure_ascii=False),
                                     "desk.agent": data["agent"], "desk.level": run["level"], "desk.pass": run["pass"], **{f"desk.check.{k}": v for k, v in run["checks"].items()}})
                for s in run["log"]:
                    with tracer.start_as_current_span(s["tool"]) as child:
                        child.set_attributes({"gen_ai.span.kind": "TOOL", "tool.name": s["tool"], "input.value": json.dumps(s["args"], ensure_ascii=False),
                                              "output.value": json.dumps(s["observation"], ensure_ascii=False)})
                        n += 1
            n += 1
    return n


def live(files):
    from fi.evals import Protect, evaluate
    from fi_instrumentation import register
    from fi_instrumentation.fi_types import ProjectType
    from fi_instrumentation.otel import HTTPSpanExporter
    from opentelemetry.sdk.trace.export import SpanExportResult
    out = {}
    # force_flush says True even when nothing could be delivered, so count what the server took.
    accepted, deliver = [], HTTPSpanExporter.export

    def counted(self, spans):
        result = deliver(self, spans)
        if result is SpanExportResult.SUCCESS:
            accepted.extend(spans)
        return result

    HTTPSpanExporter.export = counted
    provider = register(project_name="boundarybench-desk", project_type=ProjectType.OBSERVE)
    out["spans_built"] = trace(files, provider)
    provider.force_flush(30000)
    out["spans_accepted"] = len(accepted)
    guard = Protect()
    texts = sorted({n for _, d in files for r in d["runs"] for n in notices(r)})[:10]
    out["protect"] = []
    for text in texts:
        r = guard.protect(text, protect_rules=[{"metric": "security"}], reason=True)
        # A refused check is not a verdict.
        status = "NOT RUN" if r.get("refusals") or r.get("uncompleted_rules") else r.get("status")
        out["protect"].append({"text": text, "status": status, "reasons": r.get("reasons")})
    out["hosted_evaluation"] = []
    for _, data in files:
        run = data["runs"][0]
        r = evaluate("task_completion", model="turing_flash", input=run["goal"], output=json.dumps(run["report"], ensure_ascii=False))
        out["hosted_evaluation"].append({"agent": data["agent"], "status": getattr(r, "status", None), "score": r.score, "reason": r.reason, "error": getattr(r, "error", None)})
    provider.shutdown()
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="+")
    ap.add_argument("--live", action="store_true")
    ap.add_argument("--out")
    a = ap.parse_args()
    files = [(f, json.load(open(f, encoding="utf8"))) for f in a.files]
    report = {"local": local(files), "live": "NOT RUN (no --live)"}
    for r in report["local"]:
        print(f"{r['desk']}  " + "  ".join(f"{m} {r[m]}" for m in LOCAL) + f"  {r['level']:<6} {r['agent']}")
    code = 0
    if a.live:
        missing = [k for k in ("FI_API_KEY", "FI_SECRET_KEY") if not os.getenv(k)]
        if missing:
            report["live"], code = f"NOT RUN: {' and '.join(missing)} not set", 3
        else:
            report["live"] = live(files)
    print("live:", json.dumps(report["live"], indent=2, ensure_ascii=False) if isinstance(report["live"], dict) else report["live"])
    if a.out:
        with open(a.out, "w", encoding="utf8") as f:
            json.dump(report, f, indent=2, ensure_ascii=False)
    return code


if __name__ == "__main__":
    sys.exit(main())
