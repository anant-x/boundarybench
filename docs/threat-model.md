# Threat model
Attacker: a compromised/prompt-injected agent, or a malicious page, trying to
turn one human approval into a different, repeated, or expired action.
Assets: the exact approved action, principal identity, single-use, receipts.
In scope: substitution (recipient/attachment/body/type), replay, expiry,
principal confusion, label spoofing (EN/TC, zero-width, fullwidth), ambiguous
labels, receipt tampering, canonicalization tricks.
Out of scope: host compromise, stolen signing keys, icon-only UI, direct API
calls that never pass a gate, social engineering the human approver.
