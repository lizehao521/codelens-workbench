/**
 * R118 诊断探针 2：定位行数棘轮闸与基线的真实位置（仓库根 vs server）。
 * 并核对「越线」判定与棘轮清单条目是否匹配。
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)); // <root>/server/scripts
const SERVER = path.resolve(HERE, '..');
const ROOT = path.resolve(SERVER, '..');

const probe = (label, abs) => {
  if (!existsSync(abs)) return { label, abs, exists: false };
  const t = readFileSync(abs, 'utf8');
  return { label, abs, exists: true, lines: t.split('\n').length };
};

const baselinePath = path.join(ROOT, 'scripts', 'file-size-baseline.json');
let entries = [];
let limit = null;
if (existsSync(baselinePath)) {
  const b = JSON.parse(readFileSync(baselinePath, 'utf8'));
  limit = b.limit;
  entries = b.entries;
}

const target = 'server/src/services/rsi/defect-registrar.ts';
const inList = entries.find((e) => e.file === target);

console.log(
  JSON.stringify(
    {
      root: ROOT,
      gate: probe('check-file-size', path.join(ROOT, 'scripts', 'check-file-size.mjs')),
      baseline: probe('file-size-baseline', baselinePath),
      limit,
      entryCount: entries.length,
      targetEntry: inList ?? null,
      defectRegistrarLines: readFileSync(path.join(SERVER, 'src/services/rsi/defect-registrar.ts'), 'utf8').split('\n')
        .length,
    },
    null,
    2,
  ),
);
