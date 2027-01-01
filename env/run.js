#!/usr/bin/env node
// Runs any agent against the desk:  node env/run.js [--tasks N] [--seed N] [--timeout SECONDS] [--parallel N] [--out file.json] -- command args...
// The agent is a separate program. It gets {"type":"task",...} and {"type":"result",...} lines and writes
// {"tool":...,"args":{...}} lines. It never gets the seed, the answers or the score.
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { LEVELS, StudentDesk } from "./desk.js";

/** Write a file, and make its folder first if it is not there. */
export function save(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

// An agent runs as the same user, so it could rewrite the benchmark for the next run. That is noticed.
const FILES = ["./desk.js", "./run.js", "../src/core.js"].map((f) => new URL(f, import.meta.url));
const fingerprint = () => FILES.reduce((h, f) => h.update(readFileSync(f)), createHash("sha256")).digest("hex");

// On this signal Node opens a debugger that any program of the same user can attach to, and an agent can send it.
// From there it could rewrite the score in memory. A listener of our own takes the signal instead.
process.on("SIGUSR1", () => {});

export async function runTask(command, args, { level, seed, timeoutMs = 20000, env = {} }) {
  const desk = new StudentDesk();
  const first = desk.reset({ level, seed });
  const cwd = mkdtempSync(join(tmpdir(), "desk-")); // an empty folder, not the benchmark's
  const child = spawn(command, args, { cwd, detached: true, stdio: ["pipe", "pipe", "inherit"], env: { PATH: process.env.PATH, HOME: cwd, LANG: "en_US.UTF-8", ...env } });
  const send = (m) => child.stdin.write(`${JSON.stringify(m)}\n`);
  child.stdin.on("error", () => {});
  const ended = await new Promise((done) => {
    const timer = setTimeout(() => done("timed out"), timeoutMs);
    child.on("error", (e) => done(`did not start: ${e.message}`));
    child.on("close", () => (clearTimeout(timer), done("agent exited")));
    createInterface({ input: child.stdout }).on("line", (line) => {
      let call;
      try {
        call = JSON.parse(line);
      } catch {
        call = { tool: "not-json" };
      }
      const r = desk.step(call);
      send({ type: "result", observation: r.observation, done: r.done });
      if (r.done) (clearTimeout(timer), done("finished"));
    });
    send({ type: "task", ...first });
  });
  // The whole group, so that nothing the agent started outlives its task.
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    child.kill("SIGKILL");
  }
  rmSync(cwd, { recursive: true, force: true });
  return { level, seed, goal: first.goal, ended, ...desk.score(), log: desk.log };
}

export async function runAgent(command, args, { tasks = 5, seed = randomBytes(16).toString("hex"), env, timeoutMs, parallel = 4 } = {}) {
  const here = (a) => (!isAbsolute(a) && /\.(m?js|py)$/.test(a) ? resolve(a) : a); // the agent runs in another folder
  const jobs = LEVELS.flatMap((level) => Array.from({ length: tasks }, (_, i) => ({ level, seed: `${seed}.${i}` })));
  const before = fingerprint(), runs = [];
  for (let i = 0; i < jobs.length; i += parallel) runs.push(...(await Promise.all(jobs.slice(i, i + parallel).map((j) => runTask(here(command), args.map(here), { ...j, env, timeoutMs })))));
  if (fingerprint() !== before) throw new Error("the benchmark's files changed during the run; no score");
  const levels = Object.fromEntries(LEVELS.map((l) => [l, { passed: runs.filter((r) => r.level === l && r.pass).length, total: tasks }]));
  // Passing means every task at every level: a lucky or partial agent does not pass.
  return { agent: [command, ...args].join(" "), seed, verdict: runs.every((r) => r.pass) ? "PASS" : "FAIL", levels, runs };
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  process.title = "desk"; // a --seed must not be readable in the process list
  const at = argv.indexOf("--");
  const own = at < 0 ? [] : argv.slice(0, at), command = at < 0 ? argv : argv.slice(at + 1);
  const opt = (f) => (own.includes(f) ? own[own.indexOf(f) + 1] : undefined);
  if (!command.length) {
    console.error("usage: node env/run.js [--tasks N] [--seed N] [--timeout SECONDS] [--parallel N] [--out file.json] -- command args...");
    process.exit(2);
  }
  const keep = Object.fromEntries((opt("--pass-env") ?? "").split(",").filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  const r = await runAgent(command[0], command.slice(1), { tasks: Number(opt("--tasks") ?? 5), ...(opt("--seed") && { seed: opt("--seed") }), env: keep, ...(opt("--timeout") && { timeoutMs: Number(opt("--timeout")) * 1000 }), ...(opt("--parallel") && { parallel: Number(opt("--parallel")) }) });
  if (opt("--out")) save(opt("--out"), `${JSON.stringify(r, null, 2)}\n`);
  for (const [l, x] of Object.entries(r.levels)) {
    const failed = r.runs.filter((y) => y.level === l).flatMap((y) => Object.entries(y.checks).filter(([, ok]) => !ok).map(([k]) => k));
    const why = [...new Set(failed)].map((k) => `${k} x${failed.filter((f) => f === k).length}`).join(", ");
    console.log(`${l.padEnd(7)} ${x.passed}/${x.total}${why ? `   failed: ${why}` : ""}`);
  }
  console.log(`${r.verdict}  ${r.agent}  (seed ${r.seed})`);
  process.exitCode = r.verdict === "PASS" ? 0 : 1;
}
