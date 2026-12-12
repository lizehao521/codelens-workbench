// NEW14 一次性探针：闸 3（写闸复用）的判别力 —— 工具名只出现在注释里算不算「有测试引用」？
// 运行：cd server && node --experimental-strip-types scratch/n14-gate3-probe.ts
// 预期（缺陷态）：会列出 ≥1 个仅在注释里出现、却被闸判成「已覆盖」的工具。
import fs from 'node:fs';
import path from 'node:path';
import { BUILTIN_TOOLS } from '../src/tools/builtin/index.ts';

const testsDir = path.resolve(import.meta.dirname, '..', 'tests');

function collect(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', '.git', 'dist'].includes(entry.name)) continue;
      collect(abs, acc);
    } else if (entry.name.endsWith('.ts')) acc.push(abs);
  }
  return acc;
}

const lines = collect(testsDir).flatMap((file) =>
  fs.readFileSync(file, 'utf8').split(/\r?\n/).map((text, i) => ({ file, line: i + 1, text })),
);
const isCommentLine = (s: string) => /^\s*(\/\/|\/\*|\*)/.test(s);

const rows: Array<{ name: string; verdict: string; hits: number; sample?: string }> = [];
for (const def of BUILTIN_TOOLS) {
  const ids = [
    def.name,
    def.wireName,
    def.name.replace(/\W+(\w)/g, (_m, c: string) => c.toUpperCase()) + 'Tool',
    def.name.replace(/\./g, '_'),
    def.name.replace(/\./g, '-'),
  ];
  const hits = lines.filter((l) => ids.some((id) => l.text.includes(id)));
  if (hits.length === 0) {
    rows.push({ name: def.name, verdict: 'UNCOVERED', hits: 0 });
    continue;
  }
  const codeHit = hits.some((l) => !isCommentLine(l.text));
  rows.push({
    name: def.name,
    verdict: codeHit ? 'code' : 'comment-only',
    hits: hits.length,
    sample: codeHit ? undefined : `${path.relative(testsDir, hits[0]!.file)}:${hits[0]!.line}`,
  });
}

const weak = rows.filter((r) => r.verdict !== 'code');
console.log('TOTAL', rows.length, 'WEAK', weak.length);
for (const row of weak) console.log('WEAK', row.name, row.verdict, row.hits, row.sample ?? '');