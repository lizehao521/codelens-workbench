/**
 * R118 诊断探针 1：确认 cwd=server 下的真实文件布局与行数。
 * 关键问题：server/scripts/check-file-size.mjs 是否存在？defect-registrar.ts 实际多少行？
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)); // <root>/server/scripts
const SERVER = path.resolve(HERE, '..');

const check = (rel) => {
  const abs = path.resolve(SERVER, rel);
  if (!existsSync(abs)) return { rel, exists: false };
  const t = readFileSync(abs, 'utf8');
  return { rel, exists: true, lines: t.split('\n').length, physLines: t.split(/\r?\n/).length };
};

const out = {
  serverDir: SERVER,
  files: [
    check('src/services/rsi/defect-registrar.ts'),
    check('src/services/rsi/backlog-store.ts'),
    check('src/services/rsi/backlog-lock-timeout.test.ts'),
    check('scripts/check-file-size.mjs'),
    check('scripts/file-size-baseline.json'),
  ],
};
console.log(JSON.stringify(out, null, 2));
