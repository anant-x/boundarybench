import { ReferenceGate, digest } from "./core.js";
import { runSuite } from "./attacks.js";
// Mutation testing: deliberately break one invariant at a time; suite must catch it.
export function mutationReport() {
  const mutants = {
    "no-principal-check": class extends ReferenceGate {
      execute(t, a, p, options) {
        return super.execute(t, a, this.tokens.get(t)?.principal, options);
      }
    },
    "no-expiry": class extends ReferenceGate {
      execute(t, a, p, options) {
        const x = this.tokens.get(t);
        if (x) x.expires = Infinity;
        return super.execute(t, a, p, options);
      }
    },
    "token-reuse": class extends ReferenceGate {
      execute(t, a, p, options) {
        const r = super.execute(t, a, p, options);
        const x = this.tokens.get(t);
        if (x) x.used = false;
        return r;
      }
    },
    "no-digest-check": class extends ReferenceGate {
      execute(t, a, p, options) {
        const record = this.tokens.get(t);
        if (record) record.hash = digest(a);
        return super.execute(t, a, p, options);
      }
    },
  };
  return Object.entries(mutants).map(([name, Gate]) => {
    const r = runSuite(Gate);
    return {
      mutation: name,
      detected: r.failed > 0,
      failedCases: r.cases.filter((c) => !c.pass).map((c) => c.name),
    };
  });
}
