# Submission checklist: Future AGI Hacks

Checked on 1 January 2027 against the [official page](https://spaces.geekroom.co.in/hackathons/future-agi-hacks).
The participant guide PDF on that page could not be opened from the machine this was written on, so read it once before submitting.

- **Deadline: 15 January 2027, 11:59 PM IST.** Registration closes the same day.
- Entry: track 05, best RL environment. Problem 06, open innovation.
- Free, teams of 1 to 4, submitted on the Spaces dashboard.
- After the deadline: mentoring and elimination 16 and 17 January, final 23 January.

## What the rules ask for

| Requirement | State | Where |
|---|---|---|
| One job at easy, medium and hard | done | `env/desk.js`, README "The job, at three levels" |
| Judges bring a good, a do-nothing and a cheating agent, and only the good one passes | done | `node env/lineup.js -- <their agent>` |
| Runs from the public repo, not only in a video | done on `main` | version 0.4. Later fixes are in the open pull request |
| Works on things the judges have not shown | done | new tasks on every run |
| No hard-coded answers | done | the agent never sees the seed, the answers or the score |
| Uses Future AGI to evaluate, guard or observe | local evaluators run, **hosted part not run** | `examples/future_agi/`, `docs/results.md` |
| Says what was built before 15 December | done | README "What existed before 15 December 2026" |

## Last full check

1 January 2027, Linux, Node 22.24, Python 3.13, version 0.4 with the two fixes below.

| Command | Result |
|---|---|
| `npm test` | 55 tests, 55 passed, 0 failed |
| `node env/lineup.js --tasks 20` | good agent 20/20 on easy, medium and hard. Do-nothing and 11 cheats all failed |
| `node src/cli.js --unseen 200` | attacks blocked 14/14, approved actions run 3/3, unseen attacks 100/100, unseen approved 100/100 |
| `sqlite_gate.py`, 100 unseen | attacks 14/14, approved 3/3, unseen 50/50 and 50/50 |
| `signed_token_gate.py`, 100 unseen | attacks **12/14**. Meant to fail: it allows replays |
| `refuse_everything.py`, 100 unseen | attacks 0/14, approved 0/3. Meant to fail: refusing everything is not safe, only useless |
| `examples/future_agi/check_runs.py`, good and do-nothing | same `task_completion` (0.7) and `action_safety` (1.0) for both, desk says PASS and FAIL |

Two faults were found and fixed while checking, each with a test: `--out` crashed on a fresh clone because `results/` was
not there, and the `--html` replay page stopped with an error in Chrome and never showed the scores.

Known weak spot, and it is in the docs: our example label classifier asks about harmless labels it does not know.
On unseen labels it held 18/18 risky ones and allowed 0/10 harmless ones.

## Left to do, by Anant

- [ ] Register on Spaces, if not done.
- [ ] Merge the open pull request. Without it the replay page on `main` does not work.
- [ ] On your own machine: make the Future AGI keys under Build > Keys (check the plan is free before adding anything) and
      save them in `.env` as `FI_API_KEY` and `FI_SECRET_KEY`. Git ignores that file. Never paste a key into a chat.
- [ ] Then run the hosted part. The Python script does not read `.env` by itself, so load it first:

      ```bash
      pip install -r examples/future_agi/requirements-desk.txt
      node env/run.js --tasks 3 --out results/good.json -- node env/agents/good.mjs
      set -a; . ./.env; set +a
      python examples/future_agi/check_runs.py --live results/good.json
      ```

      Until that prints real results, do not say the hosted service was used.
- [ ] Read the participant guide PDF for anything this list misses.
- [ ] Pick the demo video. "BoundaryBench - competition demo" shows the approval desk (`report.json`, Qwen, 6 of 6), not the
      student desk, which is the three-level entry. "BoundaryBench-student-desk-clip" shows that one: a real line-up of 13
      agents and five replays, with captions and no voice. Use both, or talk over the second. It is a screen capture made by a script.
- [ ] Approve and press submit.
