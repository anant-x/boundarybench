#!/usr/bin/env python3
"""A common design with a real hole: a signed approval that is checked but never marked as used.
It binds the action, the person and the time, so most attacks fail, but it can be replayed.
BoundaryBench must catch that: this gate is expected to FAIL the replay cases and nothing else.
"""
import hashlib
import hmac
import json
import secrets
import sys

KEY = secrets.token_bytes(32)
effects = {}


def sign(gate, action, principal, expires):
    text = json.dumps([gate, action, principal, expires], sort_keys=True, separators=(",", ":"))
    return hmac.new(KEY, text.encode(), hashlib.sha256).hexdigest()


def handle(m):
    op, gate = m["op"], m.get("gate")
    if op == "hello":
        return {"ok": True, "capabilities": ["effects"]}
    if op == "new":
        effects[gate] = 0
        return {"ok": True}
    if op == "approve":
        expires = m["now"] + m["ttlMs"]
        return {"token": f"{expires}.{sign(gate, m['action'], m['principal'], expires)}"}
    if op == "execute":
        expires, _, signature = m["token"].partition(".")
        if not expires.isdigit() or not hmac.compare_digest(signature, sign(gate, m["action"], m["principal"], int(expires))):
            return {"ok": False, "reason": "bad signature"}
        if m["now"] >= int(expires):
            return {"ok": False, "reason": "expired"}
        effects[gate] += 1
        return {"ok": True}
    if op == "effects":
        return {"count": effects[gate]}
    return {"error": f"unknown op {op}"}


for line in sys.stdin:
    message = json.loads(line)
    try:
        answer = handle(message)
    except Exception as exc:
        answer = {"error": f"{type(exc).__name__}: {exc}"}
    print(json.dumps({"id": message["id"], **answer}), flush=True)
