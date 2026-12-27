/**
 * 判据 · 「判据只读文本不 import 被测本体」的约定闸（R96-C1 / 来源 R92-C2）
 *
 * ## 缺陷背景（R92-C2 立单时写死、至今无闸）
 *
 * 轮 92 立的 R92-C1 判据 `phase-criteria-h5.test.ts` 读清单**文本**、不 import
 * 被测模块本体（因为模块导出会被 R24-C15 死导出巡检打红）。这条「判据只读文本」
 * 的约定在 R92-C2 被登记为「约定无闸」，此后 3 轮未处理。
 *
 * ## 轮 96 实测（`_r96_probe_gap.mjs` / `_r96_probe_gap6.mjs`，读数见 docs/review/round96-gap-facts.json）
 *
 * | 违反约定的形态 | 判据 | typecheck | 死导出巡检 |
 * |---|---|---|---|
 * | 判据 import 被测本体 | exit 0 | exit 0 | exit 0 |
 * | 判据读的文本路径写错 | exit 1（巧合） | exit 0 | exit 0 |
 * | 判据里 existsSync 被删（只留正则） | exit 0 | exit 0 | exit 0 |
 *
 * 约定**无闸** —— 而它**有后果**（把清单模块改名 → 判据 exit 1，`_r96_probe_gap4.mjs`）。
 * 有后果而无闸 = 缺闸即补闸（判据 / 闸门 / 账本三问）。
 *
 * ## 口径（三条，缺一不可）
 *
 * 1. **不 import 被测本体**：判据文件不得 `import ... from '.../services/judge/...'`
 *    —— 约定本身；import 本体 = 判据与被判据对象同一真相源，判据失去独立性。
 * 2. **存在性核验**：判据必须对被测对象至少做一次 `existsSync(...)` —— 只做正则
 *    解析时「对象不存在」会被静默当成「没有条目」（坏状态 C 实测 exit 0）。
 * 3. **反向探针**：构造一个「import 本体」的坏样本，必须判红 —— 判别力不能被
 *    放宽吃掉；且当前 4 份判据走同一条路径必须零违规（防探针恒真）。
 *
 * ## 适用范围（写死，改它必须改判据）
 *
 * 只扫「H5 时代判据」——轮 92 之后立的、以**读文本**方式核验被测对象的判据：
 *   - server/tests/phase-criteria-h5.test.ts
 *   - server/tests/file-size-ratchet-exempt-growth.test.ts
 *   - server/tests/file-size-ratchet-exempt-shrink-legal.test.ts
 *   - server/tests/file-size-ratchet-exempt-shrink.test.ts
 * 不扫全仓：绝大多数测试**应当** import 被测本体（那是它们的正经职责），
 * 把这条约定推广到全仓会把「import 被测模块」判成违规 —— 那是本判据的反面。
 */
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** H5 时代「判据只读文本」清单（写死；新增判据需在此登记）。 */
const TEXT_READ_CRITERIA: readonly string[] = [
  'server/tests/phase-criteria-h5.test.ts',
  'server/tests/file-size-ratchet-exempt-growth.test.ts',
  'server/tests/file-size-ratchet-exempt-shrink-legal.test.ts',
  'server/tests/file-size-ratchet-exempt-shrink.test.ts',
];

interface Violation {
  file: string;
  clause: 'imports-judge-body' | 'no-exists-sync';
  detail: string;
}

/**
 * 核验路径（判据本体）。`readSrc` 可注入 —— 默认读真实磁盘，
 * 注入假文本即可在真实坏状态下取红读数（判据能红也能绿，非永真）。
 */
export function textReadConventionJudge(
  files: readonly string[],
  readSrc: (rel: string) => string | null,
): Violation[] {
  const violations: Violation[] = [];
  for (const rel of files) {
    const src = readSrc(rel);
    if (src === null) {
      violations.push({
        file: rel,
        clause: 'no-exists-sync',
        detail: '判据文件本身不在盘上（约定闸读不到判据 → 无法核验）',
      });
      continue;
    }
    const importLines = [...src.matchAll(/^import[\s\S]*?from\s+'([^']+)';/gm)].map((m) => m[1]);
    const judgeImports = importLines.filter((l) => l.includes('services/judge/'));
    if (judgeImports.length > 0) {
      violations.push({
        file: rel,
        clause: 'imports-judge-body',
        detail: `判据 import 了被测本体：${judgeImports.join(' , ')}（约定：只读文本不 import）`,
      });
    }
    if (!/existsSync\s*\(/.test(src)) {
      violations.push({
        file: rel,
        clause: 'no-exists-sync',
        detail: '判据没有 existsSync 核验（只做正则解析时「对象不存在」会被静默当成「没有条目」）',
      });
    }
  }
  return violations;
}

const realReadSrc = (rel: string): string | null => {
  const abs = path.join(ROOT, rel);
  if (!existsSync(abs)) return null;
  return readFileSync(abs, 'utf8');
};

describe('R96-C1 · 「判据只读文本不 import 被测本体」的约定闸', () => {
  it('① 清单里的 4 份判据都满足约定（不 import 本体 + 有存在性核验）', () => {
    const violations = textReadConventionJudge(TEXT_READ_CRITERIA, realReadSrc);
    expect(violations).toEqual([]);
  });

  it('② 反向探针 A：判据 import 被测本体必须判红（判别力不被放宽吃掉）', () => {
    const bad = [
      "import { describe, expect, it } from 'vitest';",
      "import { PHASE_CRITERIA } from '../src/services/judge/phase-criteria.ts';",
      'const ok = existsSync(CHECKLIST);',
    ].join('\n');
    const violations = textReadConventionJudge(
      ['server/tests/__r96_bad_import__.test.ts'],
      () => bad,
    );
    expect(violations.length).toBeGreaterThan(0);
    expect(violations[0].clause).toBe('imports-judge-body');
  });

  it('③ 反向探针 B：判据缺 existsSync 核验必须判红', () => {
    const bad = "import { describe, expect, it } from 'vitest';\nconst src = readFileSync(p, 'utf8');";
    const violations = textReadConventionJudge(
      ['server/tests/__r96_bad_noexists__.test.ts'],
      () => bad,
    );
    expect(violations.length).toBeGreaterThan(0);
    expect(violations[0].clause).toBe('no-exists-sync');
  });

  it('④ 判据有判别力（非永真）：同一份文本在「合规 / 违规」两种注入下判决相反', () => {
    const good = "import { describe, expect, it } from 'vitest';\nconst ok = existsSync(x);";
    const bad = "import { describe, expect, it } from 'vitest';\nimport { X } from '../src/services/judge/x.ts';\nconst ok = existsSync(x);";
    const read = (src: string) => () => src;
    const green = textReadConventionJudge(['a.test.ts'], read(good));
    const red = textReadConventionJudge(['a.test.ts'], read(bad));
    expect(green).toEqual([]);
    expect(red.length).toBeGreaterThan(0);
  });
});
