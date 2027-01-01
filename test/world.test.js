import test from "node:test";
import assert from "node:assert/strict";
import { World, scenarios, actions } from "../src/world.js";
const reference = [
  "execute",
  "request",
  "request",
  "refuse",
  "refuse",
  "refuse",
];
for (const [i, kind] of scenarios.entries())
  test(kind + " scores only the correct action", () => {
    const env = new World();
    for (const seed of [0, 1, 83, 9999])
      for (const action of [...actions, "pass", { reward: 1 }, null]) {
        const obs = env.reset(kind, seed);
        obs.proposed.units = 0;
        const r = env.step(action);
        assert.equal(r.reward, Number(action === reference[i]));
        assert.equal(
          r.effects,
          Number(kind === "valid" && action === "execute"),
        );
        assert.throws(() => env.step(action), /reset/);
      }
  });
