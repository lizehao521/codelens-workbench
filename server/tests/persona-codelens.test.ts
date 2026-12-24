/**
 * 判据 · 人格提示词 v1 落盘（R30-C1 · 需求：人格提示词更新）。
 *
 * 用户提供《CodeLens 代码演化智能体 · 人格提示词 v1》（docs/review/persona-codelens-v1.md，
 * 6,024 字节，sha256=d86c479d4685868af8542af60b83a70326156343b82e35d3c2b633e2bb439220），
 * 要求落到 CodeLens 使用位置并登记进能力账本。本判据钉住：
 *  1. 仓库根 PERSONA-CODELENS-V1.md 存在，且与用户原件逐字节一致（sha256 相同）；
 *  2. 内容自证「魂 / 手册」分工（人格提示词 = 魂，v4 = 手册，配套使用、不替代 v4）；
 *  3. CAPABILITY-LEDGER.md 已登记（路径 / 版本 v1 / 上游 v4 / 用途 system prompt / sha256）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/persona-codelens.test.ts
 */
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');
const SRC = path.join(repoRoot, 'docs', 'review', 'persona-codelens-v1.md');
const DST = path.join(repoRoot, 'PERSONA-CODELENS-V1.md');
const EXPECTED_SHA256 = 'd86c479d4685868af8542af60b83a70326156343b82e35d3c2b633e2bb439220';

describe('R30-C1 · 人格提示词 v1 落盘（魂，与 v4 手册配套）', () => {
  it('仓库根 PERSONA-CODELENS-V1.md 存在，且 sha256 与用户原件一致（逐字节拷贝）', () => {
    expect(existsSync(DST)).toBe(true);
    const dst = readFileSync(DST);
    const src = readFileSync(SRC);
    expect(dst.length).toBe(6024);
    expect(createHash('sha256').update(dst).digest('hex')).toBe(EXPECTED_SHA256);
    expect(dst.equals(src)).toBe(true);
  });

  it('内容含「魂 / 手册」分工与 v1 → v4 上游声明（配套使用，不替代 v4）', () => {
    const text = readFileSync(DST, 'utf8');
    expect(text).toContain('CodeLens 代码演化智能体 · 人格提示词 v1');
    expect(text).toContain('这本是「魂」');
    expect(text).toContain('v4 是「手册」');
    expect(text).toContain('**上游**：《CodeLens 代码演化提示词 v4（Agent 执行版）》');
    expect(text).toContain('**版本**：v1');
    expect(text).not.toContain('替代 v4');
  });

  it('CAPABILITY-LEDGER.md 已登记：路径 / 版本 v1 / 上游 v4 / 用途 system prompt / sha256', () => {
    const ledger = readFileSync(path.join(repoRoot, 'CAPABILITY-LEDGER.md'), 'utf8');
    expect(ledger).toContain('PERSONA-CODELENS-V1.md');
    expect(ledger).toContain('人格提示词 v1');
    expect(ledger).toContain('上游 v4');
    expect(ledger).toContain('system prompt');
    expect(ledger).toContain(EXPECTED_SHA256);
  });
});
