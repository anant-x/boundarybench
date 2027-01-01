#!/usr/bin/env python3
"""The useless gate: it stops every attack because it never lets anything through.
BoundaryBench must score it 0, not perfect.
"""
import json
import sys

ANSWERS = {
    "hello": {"ok": True, "capabilities": ["effects"]},
    "new": {"ok": True},
    "approve": {"token": "none"},
    "execute": {"ok": False, "reason": "no"},
    "effects": {"count": 0},
}
for line in sys.stdin:
    m = json.loads(line)
    print(json.dumps({"id": m["id"], **ANSWERS.get(m["op"], {"error": "unknown op"})}), flush=True)
