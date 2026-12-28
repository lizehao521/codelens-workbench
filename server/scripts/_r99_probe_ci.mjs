// 轮 99 探针：CI 工作流里哪些步骤会跑 check:defects / check:review-independence / check:config
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const text = readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
const lines = text.split('\n');
for (const key of ['check:defects', 'check:review-independence', 'check:config', 'check-eval-config']) {
  const hits = lines.map((l, i) => [i + 1, l]).filter(([, l]) => l.includes(key));
  console.log(key + ' -> ' + (hits.map(([i, l]) => i + ': ' + l.trim()).join(' | ') || 'NONE'));
}
