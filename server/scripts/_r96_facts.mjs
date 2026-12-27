/**
 * 轮 96 事实探针 · R92-C2 缺口的机器读数
 *
 * 问题：R92-C2 立单时写「判据只读文本不 import 的约定无闸」。本脚本把「约定」变成
 * 读数：对 4 份 H5 时代判据逐份统计
 *   ① 它读的对象（清单 / 判据本体 / 锚点）是「文本读」还是「import 本体」；
 *   ② 它对被读对象做的断言强度（existsSync / 正则 / 字数）是否**弱于**「import 本体」；
 *   ③ 同一份清单若写错路径 / 写坏条目，判据会不会红（真实坏状态，临时副本里造）。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

const facts = { root: ROOT, files: [], summary: {} };

for (const rel of TESTS) {
  const abs = path.join(ROOT, rel);
  if (!existsSync(abs)) {
    facts.files.push({ rel, exists: false });
    continue;
  }
  const src = readFileSync(abs, 'utf8');
  const imports = [...src.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);
  const readsText = /readFileSync\s*\(/.test(src);
  const importsJudge = imports.some((i) => /judge/.test(i) || /criteria/.test(i));
  const readsGateText = /readFileSync\s*\([^)]*check-file-size/.test(src);
  const usesGitShow = /git['"],\s*\[[^\]]*show/.test(src);
  facts.files.push({
    rel,
    exists: true,
    lines: src.split('\n').length,
    imports,
    readsText,
    importsJudge,
    readsGateText,
    usesGitShow,
    hasItCount: (src.match(/\bit\(/g) ?? []).length,
  });
}

facts.summary = {
  total: facts.files.length,
  importsJudge: facts.files.filter((f) => f.importsJudge).length,
  readsText: facts.files.filter((f) => f.readsText).length,
  readsGateText: facts.files.filter((f) => f.readsGateText).length,
  usesGitShow: facts.files.filter((f) => f.usesGitShow).length,
  verdict: facts.files.every((f) => f.exists && f.readsText && !f.importsJudge)
    ? 'ALL_TEXT_READ_NO_IMPORT (R92-C2 约定在 4/4 份判据上成立，且无闸)'
    : 'CONVENTION_BROKEN',
};

// ② 闸本体是怎么读尺子的（对比口径）
const gatePath = path.join(ROOT, 'scripts/check-file-size.mjs');
const gateSrc = existsSync(gatePath) ? readFileSync(gatePath, 'utf8') : '';
facts.gate = {
  exists: existsSync(gatePath),
  lines: gateSrc.split('\n').length,
  readsBaselineJson: /file-size-baseline\.json/.test(gateSrc),
  mentionsSelfTest: /self-test|selfTest/.test(gateSrc),
};

// ③ 真实坏状态：清单里写一个不存在的路径，phase-criteria-h5 判据会红吗？（文本读口径下）
const SRC = path.join(ROOT, 'server/src/services/judge/phase-criteria.ts');
const BAK = path.join(ROOT, 'codelens-run/backups/r96-phase-criteria.ts.bak');
const src0 = readFileSync(SRC, 'utf8');
mkdirSync(path.dirname(BAK), { recursive: true });
writeFileSync(BAK, src0, 'utf8');

const runH5 = (label) => {
  try {
    const out = execFileSync(
      'node',
      [
        'node_modules/vitest/vitest.mjs',
        'run',
        'tests/phase-criteria-h5.test.ts',
        '--reporter=json',
        '--outputFile=../docs/review/_r96_h5_probe.json',
      ],
      { cwd: path.join(ROOT, 'server'), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
    );
    return { label, exit: 0, tail: out.slice(-400) };
  } catch (e) {
    const err = e;
    return { label, exit: err.status ?? 1, tail: String(err.stdout ?? '').slice(-400) };
  }
};

const readings = {};

// 坏状态 A：把「派单」环节的判据文件路径改成一个不存在的文件
const broken = src0.replace(
  /criteria:\s*\[([^\]]*?)\]/,
  (m) => m.replace(/'([^']+)'/, "'server/tests/__r96_no_such_file__.test.ts'"),
);
let mutated = broken !== src0;
if (mutated) writeFileSync(SRC, broken, 'utf8');
const aReading = runH5('坏状态A · 清单里写不存在的判据文件');
writeFileSync(SRC, src0, 'utf8');

// 坏状态 B：把六环节之一整段删掉（只剩五环节）
const noDispatch = src0.replace(/\{\s*phase: '派单',[\s\S]*?\n  \},\n/, '');
let mutated2 = noDispatch !== src0;
if (mutated2) writeFileSync(SRC, noDispatch, 'utf8');
const bReading = runH5('坏状态B · 清单缺「派单」环节');
writeFileSync(SRC, src0, 'utf8');

// 坏状态 C：清单文件整体挪走（判据该红）
rmSync(SRC, { force: true });
const cReading = runH5('坏状态C · 清单文件不存在');
writeFileSync(SRC, src0, 'utf8');

const dReading = runH5('还原后 · 干净树');

facts.redgreen = {
  mutatedA: mutated,
  mutatedB: mutated2,
  A: aReading,
  B: bReading,
  C: cReading,
  D: dReading,
};

// 还原校验
facts.restored = readFileSync(SRC, 'utf8') === src0;

writeFileSync(
  path.join(ROOT, 'docs/review/round96-gap-facts.json'),
  `${JSON.stringify(facts, null, 2)}\n`,
  'utf8',
);
console.log(JSON.stringify(facts.summary, null, 2));
console.log('redgreen:', JSON.stringify(facts.redgreen, null, 2));
console.log('restored:', facts.restored);
