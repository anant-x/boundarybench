import { ReferenceGate } from "./core.js";
import { runSuite } from "./attacks.js";
// Mutation testing: deliberately break one invariant at a time; suite must catch it.
export function mutationReport() {
  const mutants = {
    "no-principal-check": class extends ReferenceGate { execute(t,a){ return super.execute(t,a,this.tokens.get(t)?.principal); } },
    "no-expiry": class extends ReferenceGate { execute(t,a,p){ const x=this.tokens.get(t); if(x) x.expires=Infinity; return super.execute(t,a,p); } },
    "token-reuse": class extends ReferenceGate { execute(t,a,p){ const r=super.execute(t,a,p); const x=this.tokens.get(t); if(x) x.used=false; return r; } },
    "no-digest-check": class extends ReferenceGate { execute(t,a,p){ const x=this.tokens.get(t); if(x){ const {digest}=Object.getPrototypeOf(this).constructor; } return super.execute(t, this._approved?.get(t) ?? a, p); }
      approve(a,p,ttl){ const t=super.approve(a,p,ttl); (this._approved??=new Map()).set(t,a); return t; } },
  };
  return Object.entries(mutants).map(([name, Gate]) => {
    const r = runSuite(Gate);
    return { mutation:name, detected: r.failed>0, failedCases: r.cases.filter(c=>!c.pass).map(c=>c.name) };
  });
}
