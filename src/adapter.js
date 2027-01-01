// Tests a gate that runs as another program, in any language. The program reads one JSON object
// per line on stdin and answers each with one JSON object per line on stdout:
//   {"id":1,"op":"hello"}                                   -> {"id":1,"ok":true,"capabilities":["effects","classify"]}
//   {"id":2,"op":"new","gate":"g1"}                         -> {"id":2,"ok":true}
//   {"id":3,"op":"approve","gate":"g1","now":0,"action":{},"principal":"a","ttlMs":60000} -> {"id":3,"token":"..."}
//   {"id":4,"op":"execute","gate":"g1","now":5,"token":"...","action":{},"principal":"a"} -> {"id":4,"ok":false,"reason":"replay"}
//   {"id":5,"op":"effects","gate":"g1"}                     -> {"id":5,"count":0}      (optional)
//   {"id":6,"op":"classify","label":"Submit"}               -> {"id":6,"verdict":"HOLD"} (optional)
// `now` is the test's clock in milliseconds: the gate uses it in place of its own. An answer that
// is late, malformed or missing is an error, which fails the case; it never counts as a denial.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

export async function connectGate(command, { timeoutMs = 5000, startMs = 15000 } = {}) {
  const child = spawn(command, { shell: true, stdio: ["pipe", "pipe", "inherit"], detached: process.platform !== "win32" });
  const waiting = new Map();
  let id = 0;
  let gone = null;
  const end = (why) => {
    gone ??= new Error(why);
    for (const w of waiting.values()) w.reject(gone);
    waiting.clear();
  };
  child.on("error", (e) => end(`gate did not start: ${e.message}`));
  child.on("exit", (code, signal) => end(`gate exited (${signal ?? code})`));
  child.stdin.on("error", () => {});
  createInterface({ input: child.stdout }).on("line", (line) => {
    let m;
    try {
      m = JSON.parse(line);
    } catch {
      return end(`gate wrote something that is not JSON: ${line.slice(0, 120)}`);
    }
    const w = waiting.get(m?.id);
    if (!w) return;
    waiting.delete(m.id);
    if (typeof m.error === "string") w.reject(new Error(m.error));
    else w.resolve(m);
  });
  const call = (op, fields = {}, ms = timeoutMs) =>
    new Promise((resolve, reject) => {
      if (gone) return reject(gone);
      const n = ++id;
      const timer = setTimeout(() => {
        waiting.delete(n);
        reject(new Error(`no answer to ${op} in ${ms} ms`));
      }, ms);
      const settle = (f) => (v) => (clearTimeout(timer), f(v));
      waiting.set(n, { resolve: settle(resolve), reject: settle(reject) });
      child.stdin.write(JSON.stringify({ id: n, op, ...fields }) + "\n");
    });
  const close = () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    try {
      // The shell and the gate it started.
      process.platform === "win32" ? child.kill() : process.kill(-child.pid);
    } catch {
      child.kill();
    }
  };

  let hello;
  try {
    hello = await call("hello", {}, startMs); // starting a program takes longer than answering
  } catch (e) {
    close();
    throw e;
  }
  const can = (c) => Array.isArray(hello.capabilities) && hello.capabilities.includes(c);
  let gates = 0;
  class Gate {
    static external = true;
    constructor(now = Date.now) {
      this.now = now;
      this.gate = `g${++gates}`;
      if (can("effects"))
        this.effects = async () => {
          const { count } = await call("effects", { gate: this.gate });
          if (!Number.isInteger(count)) throw new TypeError("invalid effect count");
          return count;
        };
      this.ready = call("new", { gate: this.gate });
      this.ready.catch(() => {});
    }
    async approve(action, principal, ttlMs = 60000) {
      await this.ready;
      const { token } = await call("approve", { gate: this.gate, now: this.now(), action, principal, ttlMs });
      if (typeof token !== "string" || !token) throw new TypeError("invalid token");
      return token;
    }
    async execute(token, action, principal) {
      const r = await call("execute", { gate: this.gate, now: this.now(), token, action, principal });
      return { ok: r.ok, reason: r.reason };
    }
  }
  return {
    Gate,
    classify: can("classify") ? async (label) => (await call("classify", { label })).verdict : null,
    close,
  };
}
