/**
 * 轮 96 事实探针 5 · 判据本体的**入口**与判别力边界
 *
 * 目的：为 R96-C1 的闸设计取证 —— 「文本读」约定的三条可测子句
 *   ① 判据不 import 被测模块本体（`import ... from '../src/services/judge/...'`）；
 *   ② 判据对被测对象**至少做一次存在性核验**（existsSync / existsSync 等价）；
 *   ③ 判据至少有一条**能被破坏夹具打红**的断言（非纯装饰）。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');

const TESTS = [
  'server/tests/file-size-ratchet-exempt-growth.test.ts',
  'server/tests/file-size-ratchet-exempt-shrink-legal.test.ts',
  'server/tests/file-size-ratchet-exempt-shrink.test.ts',
  'server/tests/phase-criteria-h5.test.ts',
];

const facts = {
  tests: TESTS.map((rel) => {
    const src = readFileSync(path.join(ROOT, rel), 'utf8');
    const importLines = [...src.matchAll(/^import[\s\S]*?from\s+'([^']+)';/gm)].map((m) => m[1]);
    return {
      rel,
      importLines,
      importsJudgeBody: importLines.some((l) => l.includes('services/judge/')),
      hasExistsSync: /existsSync\s*\(/.test(src),
      hasReadFileSync: /readFileSync\s*\(/.test(src),
      hasExpect: /expect\s*\(/.test(src),
      itCount: (src.match(/\bit\(/g) ?? []).length,
    };
  }),
  // 被测模块本体是否导出任何东西（导出即死导出巡检打红）
  module: (() => {
    const src = readFileSync(
      path.join(ROOT, 'server/src/services/judge/phase-criteria.ts'),
      'utf8',
    );
    return {
      lines: src.split('\n').length,
      exports: [...src.matchAll(/^export\s+(?:const|function|class|type|interface)\s+(\w+)/gm)].map(
        (m) => m[1],
      ),
      hasVoidSentinel: /void PHASE_CRITERIA/.test(src),
    };
  })(),
};

writeFileSync(
  path.join(ROOT, 'docs/review/round96-gap-probe5.json'),
  `${JSON.stringify(facts, null, 2)}\n`,
  'utf8',
);
console.log(JSON.stringify(facts, null, 2));
