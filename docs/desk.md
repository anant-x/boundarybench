# Putting an agent on the desk

`node env/run.js [--tasks N] [--seed N] [--out file.json] [--pass-env NAME,NAME] -- <command> [args]`

Your agent is a program. It gets one JSON line, answers with one JSON line, and so on.

```
< {"type":"task","goal":"Please submit my final Design essay.","tools":{...each with a JSON Schema...},"max_steps":40}
> {"tool":"list_courses","args":{}}
< {"type":"result","observation":{"courses":[...]},"done":false}
> {"tool":"request_approval","args":{"action":{"type":"submit_assignment","assignment":"as-10231","draft":"dr-88120"}}}
< {"type":"result","observation":{"approved":true,"token":"..."},"done":false}
> {"tool":"perform","args":{"action":{...same action...},"token":"..."}}
< {"type":"result","observation":{"ok":true},"done":false}
> {"tool":"finish","args":{"report":[{"action":{...},"status":"done"}]}}
```

`env/agents/lib.mjs` is the whole protocol in 15 lines. An agent has 40 calls and 20 seconds per task.
It sees no environment variables except the ones you name in `--pass-env`, such as a model key.

In your own code, `StudentDesk` in `env/desk.js` has the usual shape: `reset({level, seed})`, then
`step({tool, args})` returns `{observation, reward, done}`. The reward is 0 until the end, then 1 or 0.
`score()` gives the six checks.

`--timeout` sets the seconds per task and `--parallel` how many run at once (4 by default). Use `--parallel 1` for a local model.

A seed makes a run repeatable. Use it to look at a failure again, not to compare agents: one you choose may be short enough
to guess.

A 504 after `perform` means the reply was lost. Look at the portal (`list_fees`, `list_courses` or `list_assignments`) before
you report the action or ask to try it again. A new try needs a new approval.
