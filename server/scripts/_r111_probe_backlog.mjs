import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const raw = JSON.parse(readFileSync(path.join(ROOT, '.self-upgrade', 'backlog.json'), 'utf8'));
const entries = raw.entries || [];
const byStatus = {};
for (const e of entries) byStatus[e.status] = (byStatus[e.status] || 0) + 1;
console.log(JSON.stringify({ topKeys: Object.keys(raw), entries: entries.length, byStatus }, null, 2));
const open = entries.filter((e) => !/done|closed|fixed|verified/i.test(String(e.status)));
for (const e of open.slice(0, 80)) {
  console.log(
    JSON.stringify({
      id: e.id || e.code || e.key,
      status: e.status,
      title: String(e.title || e.summary || e.reason || '').slice(0, 200),
    }),
  );
}
