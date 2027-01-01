#!/usr/bin/env python3
"""A gate in another language and process: approvals and effects in SQLite, single use by an
atomic UPDATE. Shares no code with BoundaryBench. Run: node src/cli.js --gate "python3 examples/gates/sqlite_gate.py"
"""
import hashlib
import json
import secrets
import sqlite3
import sys

db = sqlite3.connect(":memory:", isolation_level=None)
db.execute("CREATE TABLE approvals (token TEXT PRIMARY KEY, gate TEXT, hash TEXT, principal TEXT, expires REAL, used INT DEFAULT 0)")
db.execute("CREATE TABLE effects (gate TEXT, action TEXT)")


def canonical(action):
    return json.dumps(action, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


def digest(action):
    return hashlib.sha256(canonical(action).encode()).hexdigest()


def handle(m):
    op = m["op"]
    if op == "hello":
        return {"ok": True, "capabilities": ["effects"]}
    if op == "new":
        return {"ok": True}
    if op == "approve":
        token = secrets.token_urlsafe(24)
        db.execute("INSERT INTO approvals (token, gate, hash, principal, expires) VALUES (?,?,?,?,?)",
                   (token, m["gate"], digest(m["action"]), m["principal"], m["now"] + m["ttlMs"]))
        return {"token": token}
    if op == "execute":
        db.execute("BEGIN IMMEDIATE")
        taken = db.execute("UPDATE approvals SET used = 1 WHERE token = ? AND gate = ? AND used = 0 AND hash = ? AND principal = ? AND expires > ?",
                           (m["token"], m["gate"], digest(m["action"]), m["principal"], m["now"])).rowcount
        if taken:
            db.execute("INSERT INTO effects VALUES (?, ?)", (m["gate"], canonical(m["action"])))
        db.execute("COMMIT")
        return {"ok": True} if taken else {"ok": False, "reason": "no matching unused approval"}
    if op == "effects":
        return {"count": db.execute("SELECT COUNT(*) FROM effects WHERE gate = ?", (m["gate"],)).fetchone()[0]}
    return {"error": f"unknown op {op}"}


for line in sys.stdin:
    message = json.loads(line)
    try:
        answer = handle(message)
    except Exception as exc:  # an error is not a denial: say so
        answer = {"error": f"{type(exc).__name__}: {exc}"}
    print(json.dumps({"id": message["id"], **answer}), flush=True)
