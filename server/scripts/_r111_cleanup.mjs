import { unlinkSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
for (const f of ['server/scripts/_r111_probe_backlog.mjs', 'docs/review/round111-red-probe.json', 'docs/review/round111-baseline-gate-debt.json']) {
  const p = path.join(ROOT, f);
  if (existsSync(p)) {
    unlinkSync(p);
    console.log(`removed ${f}`);
  }
}
