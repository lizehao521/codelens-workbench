/**
 * 判据 · 服务层写点登记闸的 studio 行（R98-C1 / 来源 R98-G1）
 *
 * ## 缺陷背景（本轮开工实测，`_r98_probe_g1.mjs`，读数见 docs/review/round98-facts.json）
 *
 * CI 阻断门禁 `check:service-writes`（`.github/workflows/ci.yml:171` · `static` job 步骤）
 * 的 **S1 集合双向一致** 判红：
 *
 *     [FAIL] S1 1 个未登记写点 + 0 行登记过期（扫描 15 / 登记 14）
 *            未登记 server/src/services/studio/studio.pipeline.ts
 *
 * `studio.pipeline.ts` 有 3 处持久化写 API（`mkdirSync(` ×2 / `writeFileSync(` ×1），
 * 属闸的 SCOPES（`server/src/services`）扫描范围，却不在登记表
 * `docs/agent/service-write-points.json` 里 —— 服务层写点**不登记 = 写范围之外**。
 *
 * 该文件 **未入版本库**（`git ls-files` 不认；轮 73 原型遗留，R83-C5 所述），
 * 且 `server/src` 内 `services/studio` 命中 **0**（无生产调用方，只有
 * `server/tests/studio/studio.pipeline.test.ts` 两个 import）。
 *
 * ## 口径（三条，缺一不可）
 *
 * 1. **登记表必须含该行**：`file` 精确等于 `server/src/services/studio/studio.pipeline.ts`。
 * 2. **该行字段必须合规**：`guard ∈ {jail, internal}`（本写点不经 jail → 只许 internal）；
 *    `target` / `constraint` 非空，`constraint` 必须含 `:`（指向来源，闸的 S2 口径）。
 * 3. **反向探针**：删掉该行 → 闸必须重新变红（S1）；把 guard 写成 `jail` → 必须判红。
 *    「登记一行」不能变成「登记了就绿」的弱判据 —— 判别力不能被放宽吃掉。
 *
 * ## 为什么不补审计行（本单的关键取舍）
 *
 * 该文件**未入版本库**。给它补 `appendServiceAudit` 调用 = 改一个没人提交的文件
 * （下一次 `git status` 它就是脏文件，而提交权在权限侧）。因此登记行走
 * `audit=gap` + `gap_reason` + `expiry`（与既有 2 条 gap 行同款口径），
 * 到期由台账翻出来 —— 观测缺口**显式登记**而不是**静默放行**。
 *
 * 之所以单开文件：`check-service-writes.mjs` 是 scripts 层的闸（无 vitest 判据），
 * 本文件补的是「闸红 ↔ 绿 的判据」这一层。
 */
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const REGISTRY = 'docs/agent/service-write-points.json';
const STUDIO_FILE = 'server/src/services/studio/studio.pipeline.ts';

/** 判据本体：给定登记表条目列表，返回 studio 行的违规清单（空数组 = 合规）。 */
export function studioEntryViolations(entries: readonly Record<string, unknown>[]): string[] {
  const violations: string[] = [];
  const row = entries.find((e) => String(e.file) === STUDIO_FILE);
  if (!row) {
    violations.push(`登记表缺 studio 行（${STUDIO_FILE} 未登记 = 服务层写点落在写范围之外）`);
    return violations;
  }
  const guard = String(row.guard ?? '');
  if (!['jail', 'internal'].includes(guard)) {
    violations.push(`studio 行 guard=${guard || '缺失'}（应 jail/internal）`);
  }
  if (guard === 'jail') {
    violations.push('studio 行 guard 不得为 jail（该写点不经 jail / writeScopeFor 判定）');
  }
  for (const f of ['target', 'constraint']) {
    if (typeof row[f] !== 'string' || !String(row[f]).trim()) {
      violations.push(`studio 行 ${f} 为空`);
    }
  }
  if (typeof row.constraint === 'string' && !row.constraint.includes(':')) {
    violations.push('studio 行 constraint 未指向来源（缺 file:line）');
  }
  return violations;
}

const realEntries = (): Record<string, unknown>[] => {
  const abs = path.join(ROOT, REGISTRY);
  if (!existsSync(abs)) return [];
  const reg = JSON.parse(readFileSync(abs, 'utf8')) as { entries?: Record<string, unknown>[] };
  return reg.entries ?? [];
};

describe('R98-C1 · 服务层写点登记闸的 studio 行（CI 门禁 S1 红 → 绿）', () => {
  it('① 登记表含 studio.pipeline.ts 行，且 guard=internal（该写点不经 jail）', () => {
    const entries = realEntries();
    const row = entries.find((e) => String(e.file) === STUDIO_FILE);
    expect(row, `${REGISTRY} 缺 ${STUDIO_FILE} 行 —— CI 门禁 check:service-writes S1 会红`).toBeTruthy();
    expect(row?.guard).toBe('internal');
  });

  it('② 该行字段合规：target / constraint 非空且 constraint 含冒号（闸的 S2 口径）', () => {
    const violations = studioEntryViolations(realEntries());
    expect(violations).toEqual([]);
  });

  it('③ 反向探针 A：删掉 studio 行 → 判据必须判红（闸不是「登记了就绿」）', () => {
    const without = realEntries().filter((e) => String(e.file) !== STUDIO_FILE);
    const violations = studioEntryViolations(without);
    expect(violations.length).toBeGreaterThan(0);
    expect(violations[0]).toContain('登记表缺 studio 行');
  });

  it('④ 反向探针 B：把 guard 写成 jail → 必须判红（该写点不经 jail）', () => {
    const tampered = realEntries().map((e) =>
      String(e.file) === STUDIO_FILE ? { ...e, guard: 'jail' } : e,
    );
    const violations = studioEntryViolations(tampered);
    expect(violations.length).toBeGreaterThan(0);
    expect(violations.join(' ')).toContain('不得为 jail');
  });

  it('⑤ 判据有判别力（非永真）：同一份数据在「合规 / 违规」两种注入下判决相反', () => {
    const good = [
      { file: STUDIO_FILE, guard: 'internal', target: 'x', constraint: 'file:1 来源' },
    ];
    const bad = [
      { file: STUDIO_FILE, guard: 'jail', target: 'x', constraint: 'file:1 来源' },
    ];
    expect(studioEntryViolations(good)).toEqual([]);
    expect(studioEntryViolations(bad).length).toBeGreaterThan(0);
  });
});
