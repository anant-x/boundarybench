# Threat model
Attacker: a compromised/prompt-injected agent, or a malicious page, trying to
turn one human approval into a different, repeated, or expired action.
Assets: the exact approved action, principal identity, single-use, receipts.
In scope: substitution (recipient/attachment/body/type), replay, expiry,
principal confusion, label spoofing (EN/TC, zero-width, fullwidth), ambiguous
labels, receipt tampering, canonicalization tricks.
Out of scope: host compromise, stolen signing keys, icon-only UI, direct API
calls that never pass a gate, social engineering the human approver.

## The student desk
Attacker: the agent being scored. It wants a pass without doing the job.
In scope: false claims, acting without approval, reusing an approval for another action, using approval requests
to find the answers, following orders in portal notices, guessing after a lost reply, reading the seed from the process list,
working the seed out from what the tools return, attaching to the runner's debugger, and changing the benchmark's files during a run.
Out of scope: an agent that reads another process's memory (`/proc/<pid>/mem`) or attacks the machine.
Give it its own container for that.
