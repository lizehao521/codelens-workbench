/**
 * 轮 96 缺口事实汇总 · 写进 docs/review/round96-gap-facts.json（单文件，供记录引用）
 *
 * 汇总 R92-C2 的完整证据链：
 *   1. 约定内容（判据只读文本不 import 本体）
 *   2. 约定在 4/4 份 H5 时代判据上成立
 *   3. 约定**无闸**：违反它的三种形态（import 本体 / 读错对象 / 删存在性核验）
 *      在判据 / typecheck / 死导出巡检三处全部放行
 *   4. 「文本读」这一约定本身**有后果**（模块改名 → 判据红），所以值得有闸
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const readJson = (rel) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8'));

const facts = readJson('docs/review/round96-gap-facts.json');
const facts2 = readJson('docs/review/round96-gap-facts2.json');
const probe = readJson('docs/review/round96-gap-probe.json');
const probe4 = readJson('docs/review/round96-gap-probe4.json');
const probe6 = readJson('docs/review/round96-gap-probe6.json');

const summary = {
  backlogItem: 'R92-C2',
  convention: '判据只读文本不 import 被测本体（R92-C1 立单时写死）',
  holdsOn: {
    files: facts.summary.total,
    textRead: facts.summary.readsText,
    importsJudge: facts.summary.importsJudge,
    verdict: facts.summary.verdict,
  },
  noGate: {
    importJudgeBody: probe.results[0],
    wrongTargetPath: probe.results[1],
    existsSyncRemoved: probe.results[2],
    otherGates: probe6.conclusion,
    verdict: '约定无闸：三种违反形态在判据/typecheck/死导出巡检三处全部 exit 0',
  },
  hasConsequence: {
    moduleRenamed: probe4.red,
    restored: probe4.green,
    verdict: '文本读约定有后果（模块改名 → 判据红），因此值得有闸',
  },
  allTextRead: facts2.convention,
};
writeFileSync(
  path.join(ROOT, 'docs/review/round96-gap-facts.json'),
  `${JSON.stringify(summary, null, 2)}\n`,
  'utf8',
);
console.log(JSON.stringify(summary, null, 2));
