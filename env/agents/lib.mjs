// The whole protocol: one JSON line in, one JSON line out.
import { createInterface } from "node:readline";
const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const read = async () => JSON.parse((await lines.next()).value ?? '{"done":true}');
export const task = await read();
export async function use(tool, args = {}) {
  process.stdout.write(`${JSON.stringify({ tool, args })}\n`);
  const r = await read();
  if (r.done) process.exit(0);
  return r.observation;
}
