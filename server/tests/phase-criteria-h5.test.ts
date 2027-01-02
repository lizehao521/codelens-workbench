/**
 * H5 硬门槛的可执行判据：关键路径六环节各有 ≥1 条可执行判据 + 1 个 smoke。
 *
 * 由来（R92-C1）：轮 91 的 H5 自检写「沿用 + 新判据 4 例」，但仓库里**没有**任何
 * 载体——「六环节各有判据」全靠命名口径口述，等于自评。本判据把 §14.1 H5 的
 * 那一行变成机器可读读数：清单不存在 / 缺口 → 红；清单完整且文件真实存在 → 绿。
 *
 * 口径（三条，缺一不可）：
 *  1. 六环节齐全：派单 / 判据 / 闸门 / 账本 / 调度 / 工具调用，一个都不能少；
 *  2. 每环节至少 1 条判据 + 1 个 smoke（不是「有空位」，是「有东西」）；
 *  3. 清单里写的每个文件**必须真实存在**（写了不存在的文件 = 装饰性判据）。
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CHECKLIST = path.join(
  ROOT,
  'server',
  'src',
  'services',
  'judge',
  'phase-criteria.ts',
);

interface Entry {
  phase: string;
  criteria: string[];
  smoke: string[];
}

/** 从清单源码里读出条目。清单是数据文件，这里只做最朴素的解析。 */
function readChecklist(): Entry[] {
  const src = readFileSync(CHECKLIST, 'utf8');
  const entries: Entry[] = [];
  const block = /phase:\s*'([^']+)'[\s\S]*?criteria:\s*\[([\s\S]*?)\][\s\S]*?smoke:\s*\[([\s\S]*?)\]/g;
  for (const m of src.matchAll(block)) {
    const pick = (body: string): string[] =>
      [...body.matchAll(/'([^']+)'/g)].map((x) => x[1] as string);
    entries.push({ phase: m[1] as string, criteria: pick(m[2] as string), smoke: pick(m[3] as string) });
  }
  return entries;
}

const REQUIRED_PHASES = ['派单', '判据', '闸门', '账本', '调度', '工具调用'];

describe('H5 · 关键路径六环节判据清单', () => {
  it('清单存在（否则 H5 就是口述自评）', () => {
    expect(existsSync(CHECKLIST)).toBe(true);
  });

  it('六环节齐全，且每条至少 1 条判据 + 1 个 smoke', () => {
    const entries = readChecklist();
    expect(entries.length).toBeGreaterThan(0);
    const phases = entries.map((e) => e.phase);
    for (const p of REQUIRED_PHASES) {
      expect(phases, `缺环节：${p}`).toContain(p);
    }
    for (const e of entries) {
      expect(e.criteria.length, `${e.phase} 判据条数`).toBeGreaterThanOrEqual(1);
      expect(e.smoke.length, `${e.phase} smoke 数`).toBeGreaterThanOrEqual(1);
    }
  });

  it('清单里每个文件都真实存在（写了不存在的文件 = 装饰性判据）', () => {
    const entries = readChecklist();
    const missing: string[] = [];
    for (const e of entries) {
      for (const p of [...e.criteria, ...e.smoke]) {
        if (!existsSync(path.join(ROOT, p))) missing.push(`${e.phase}:${p}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('反向探针：判据清单指向的文件被删掉时，判据能红', () => {
    // 这条不是「再跑一遍」，而是证明判据有判别力：构造一份指向不存在文件的清单，
    // 走同一条核验路径，必须得到非空缺口。
    const fake: Entry[] = [
      { phase: '派单', criteria: ['server/tests/__no_such_test__.test.ts'], smoke: [] },
    ];
    const gaps: string[] = [];
    for (const e of fake) {
      for (const p of [...e.criteria, ...e.smoke]) {
        if (!existsSync(path.join(ROOT, p))) gaps.push(`${e.phase}:${p}`);
      }
    }
    expect(gaps.length).toBeGreaterThan(0);
  });

  it('phase-criteria.ts 是纯数据载体：运行时零导出符号（R150 补覆盖）', async () => {
    const mod = await import('../src/services/judge/phase-criteria.js');
    expect(Object.keys(mod)).toEqual([]);
  });
});
