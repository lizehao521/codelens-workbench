/**
 * 轮 96 事实探针 2 · R92-C2「判据只读文本不 import」的约定强度
 *
 * Q1 约定在 4 份 H5 时代判据上成立几条？（文本读 / import 本体 / 断言强度）
 * Q2 若把「文本读」当闸，它能拦住什么、拦不住什么？
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');

const TESTS = [
  'server/tests/file-size-ratchet-exempt-shrink-legal.test.ts',
  'server/tests/file-size-ratchet-exempt-shrink.test.ts',
  'server/tests/file-size-ratchet-exempt-growth.test.ts',
  'server/tests/phase-criteria-h5.test.ts',
];

const perFile = TESTS.map((rel) => {
  const src = readFileSync(path.join(ROOT, rel), 'utf8');
  return {
    rel,
    lines: src.split('\n').length,
    itCount: (src.match(/\bit\(/g) ?? []).length,
    hasReadFileSync: /readFileSync\s*\(/.test(src),
    hasExistsSync: /existsSync\s*\(/.test(src),
    hasRegexOnText: /matchAll|\.match\(/.test(src),
    importsFromSrc: [...src.matchAll(/from\s+'([^']+)'/g)]
      .map((m) => m[1])
      .filter((i) => i.includes('src/') || i.includes('services')),
    strength: /existsSync\s*\(/.test(src)
      ? 'existsSync(存在性) + 正则(文本形状)'
      : '正则(文本形状)',
  };
});

const SRC = path.join(ROOT, 'server/src/services/judge/phase-criteria.ts');
const src0 = readFileSync(SRC, 'utf8');

const run = (label) => {
  try {
    execFileSync(
      'node',
      [
        'node_modules/vitest/vitest.mjs',
        'run',
        'tests/phase-criteria-h5.test.ts',
        '--reporter=json',
        '--outputFile=../docs/review/_r96_h5_probe2.json',
      ],
      { cwd: path.join(ROOT, 'server'), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
    );
    return { label, exit: 0 };
  } catch (e) {
    return { label, exit: e.status ?? 1 };
  }
};

rmSync(SRC, { force: true });
const missingReading = run();
writeFileSync(SRC, src0, 'utf8');
const restoredReading = run();

const facts = {
  perFile,
  convention: {
    allTextRead: perFile.every((f) => f.hasReadFileSync),
    anyImportsJudgeBody: perFile.some((f) => f.importsFromSrc.length > 0),
    verdict: perFile.some((f) => f.importsFromSrc.length > 0)
      ? 'CONVENTION_BROKEN'
      : 'CONVENTION_HOLDS_ON_4_FILES',
  },
  textReadNotAGate: {
    missingChecklistFile: missingReading,
    restored: restoredReading,
    note: '清单文件被删 → 判据红（existsSync 起作用）；但清单**内容写错**（判据文件路径写错）时文本读口径拦不住 —— 只有逐条 existsSync 才拦得住（见 _r96_facts.mjs 坏状态 A）。',
  },
  restoredOk: readFileSync(SRC, 'utf8') === src0,
};

writeFileSync(
  path.join(ROOT, 'docs/review/round96-gap-facts2.json'),
  `${JSON.stringify(facts, null, 2)}\n`,
  'utf8',
);
console.log(JSON.stringify(facts, null, 2));
