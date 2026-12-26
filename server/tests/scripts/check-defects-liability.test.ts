/**
 * D10 · 分摊闸 + D5 · open/deferred 语义（R14 · v2.88.3）· 红例常驻。
 *
 * 为什么单开一个文件而不是塞进 `check-defects.test.ts`：那个文件已 192 行，行数棘轮（增量 ≤300 行）
 * 只许缩不许升；把红例挪到这里，既保住棘轮，也让"分摊/语义"这组判据的用例聚在一起。
 *
 * 三个必红例（对应 R14 的三条断言）：
 *   ① 同一到期日压 9 条（上限 8）                → D10 FAIL
 *   ② 负债到期日只落 1 个日期（要求 ≥3）          → D10 FAIL
 *   ③ deferred 跨期超一次授权窗口（30+3）         → D5 FAIL（二次延期）
 * 另加两条语义例：deferred 缺 deferred_since、open 写未来到期日（都是"定义收紧"的机检面）。
 * 全部真跑 `spawnSync`，不看源码文本（grep 源码只能证明"写了字"，证明不了"真会红"）。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const script = path.join(repoRoot, 'scripts', 'check-defects.mjs');
const TODAY = '2026-12-26';

const run = (args: string[]) =>
  spawnSync(process.execPath, [script, ...args], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });

const CLAUSES = {
  clauses: [
    { clause_id: 'SK-§9', text: '多执行者写隔离' },
    { clause_id: 'SK-§8', text: '11 步流程与四道闸门' },
  ],
};

/** 一行合规 deferred：refutation 带窗口枚举（30 自然日）+ 量化数字，满足 D7。 */
const deferredRow = (id: string, recheck: string, since: string) => ({
  id,
  clause_id: 'SK-§9',
  type: '结构债',
  location: 'server/src/x.ts:1',
  status: 'deferred',
  fixed_in: null,
  refutation: '若 30 自然日内无真实越界用例即维持；到期未复核则转 open',
  recheck_date: recheck,
  deferred_since: since,
  evidence: '实测于本轮',
});

function fixture(rows: Array<Record<string, unknown>>) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'defects-liab-'));
  mkdirSync(path.join(dir, 'docs', 'review'), { recursive: true });
  writeFileSync(path.join(dir, 'docs', 'review', 'defects-clauses.json'), JSON.stringify(CLAUSES));
  writeFileSync(path.join(dir, 'docs', 'review', 'defects.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  return dir;
}

describe('D10 分摊闸 + D5 语义 · 红例常驻', () => {
  it('绿基线：5 个到期日 × ≤8 条、跨期 ≤33 天 → PASS（证明判据不是恒红）', () => {
    const rows = [
      ...['2027-01-08', '2027-01-13', '2027-01-18'].flatMap((d) =>
        Array.from({ length: 3 }, (_, i) => deferredRow(`R9-RB-C${d.slice(-2)}${i}`, d, '2026-12-25')),
      ),
    ];
    const r = run([`--root=${fixture(rows)}`, `--today=${TODAY}`]);
    expect(r.stdout, r.stderr).toMatch(/D10[\s\S]*分摊合规：负债 9 条落在 3 个到期日/);
    expect(r.stdout).not.toContain('[FAIL] D10');
  });

  it('红例①：同一到期日压 9 条（上限 8）→ D10 FAIL（只报压缩，不报日期数）', () => {
    const rows = [
      ...Array.from({ length: 9 }, (_, i) => deferredRow(`R12-B-C${i + 1}0`, '2027-01-08', '2026-12-25')),
      deferredRow('R13-M-C1x', '2027-01-13', '2026-12-26'),
      deferredRow('R13-M-C2x', '2027-01-18', '2026-12-26'),
    ];
    const r = run([`--root=${fixture(rows)}`, `--today=${TODAY}`]);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('压了 9 条（上限 8）');
    // 日期数 3 个已满足 → 不应再报"只落在 N 个日期"（否则两处判据混在一起，读不出真因）
    expect(r.stdout).not.toContain('到期日只落在');
  });

  it('红例②：负债到期日只落 1 个日期（要求 ≥3）→ D10 FAIL', () => {
    const rows = Array.from({ length: 4 }, (_, i) => deferredRow(`R6-C${i + 1}0`, '2027-01-25', '2026-12-25'));
    const r = run([`--root=${fixture(rows)}`, `--today=${TODAY}`]);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('到期日只落在 1 个日期（至少 3 个）');
    // 单日 4 条未超 8 → 不应报压缩
    expect(r.stdout).not.toContain('压了 4 条');
  });

  it('红例③：deferred 首挂 2026-11-01 → 到期 2027-01-25 跨 85 天 → D5 FAIL（二次延期）', () => {
    const r = run([`--root=${fixture([deferredRow('K-03x', '2027-01-25', '2026-11-01')])}`, `--today=${TODAY}`]);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('跨 85 天，超过一次授权窗口（30+3 天）= 二次延期');
  });

  it('负例④：deferred 缺 deferred_since → D1/D5 FAIL（无从判定二次延期）', () => {
    const row: Record<string, unknown> = deferredRow('K-04x', '2027-01-13', '2026-12-25');
    delete row.deferred_since;
    const r = run([`--root=${fixture([row])}`, `--today=${TODAY}`]);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('deferred 行缺 deferred_since');
  });

  it('负例⑤：open 行写未来到期日 → D5 FAIL（把"今天必须做"偷改成延期）', () => {
    const r = run([
      `--root=${fixture([
        {
          ...deferredRow('R14-M-C9x', '2027-01-13', '2026-12-26'),
          status: 'open',
        },
      ])}`,
      `--today=${TODAY}`,
    ]);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('open = 当天必须处理的显式负债');
  });

  it('负例⑥：到期日超出窗口（> today+33）→ D10 FAIL（不许用远期日期绕过分摊）', () => {
    const rows = [
      ...Array.from({ length: 3 }, (_, i) => deferredRow(`R9-RA-C${i + 5}x`, '2099-01-01', '2026-12-25')),
    ];
    const r = run([`--root=${fixture(rows)}`, `--today=${TODAY}`]);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('超出窗口');
  });

  // D2 第四轮命中 H-D1：`overdue` 曾存字符串却按 `r.obj.id` 取 id → 到期行 + `--json` 直接 TypeError
  // （平时 overdue 为空，崩点被掩蔽）。这条钉住「有到期行时 --json 仍能序列化且给出 id」。
  it('负例⑦（H-D1 回归）：到期行 + `--json` 必须能序列化，且 overdue 给出 id', () => {
    const rows = [deferredRow('K-01', '2026-01-01', '2026-01-01'), deferredRow('K-02', '2027-01-13', '2026-12-25')];
    const r = run([`--root=${fixture(rows)}`, `--today=${TODAY}`, '--json']);
    expect(r.status).toBe(1);
    expect(r.stderr).not.toContain('TypeError');
    const out = JSON.parse(r.stdout);
    expect(out.ok).toBe(false);
    expect(out.overdue).toEqual(['K-01']);
    expect(out.liability.total).toBe(2);
  });
});
