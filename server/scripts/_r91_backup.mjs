/** R91-C1 备份脚本 —— 执行前把这 12 个测试文件复制到 codelens-run/backups/（带时间戳）。 */
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve('tests');
const OUT = path.resolve('..', 'codelens-run', 'backups');
if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');

const FILES = [
  'accounting-integrity.test.ts',
  'approval-dedup.test.ts',
  'executor-scope-marker.test.ts',
  'executor.service.test.ts',
  'mcp-first-use-approval.test.ts',
  'output-governance.test.ts',
  'review-facts-projection.test.ts',
  'self-upgrade/file-batch-atomicity.test.ts',
  'self-upgrade/fs-read-observation.test.ts',
  'sys-exec.test.ts',
  'tool-timeout-closure.test.ts',
  'tool-timeout-followup.test.ts',
];

let n = 0;
for (const rel of FILES) {
  const src = path.join(ROOT, rel);
  const dest = path.join(OUT, `r91-${stamp}__${rel.split('/').join('_')}.bak`);
  copyFileSync(src, dest);
  n += 1;
}
console.log('backed up', n, 'files to', OUT);
