/**
 * 轮 107 · R107-C1 判据：已确认 fixed 的复现判据销账闭环（承接 R105-C2 / R106-C2）。
 *
 * 现状（红）：
 *   - 轮 106 R106-C1 修复有据静默口径后，docs/review/repro/manifest.json 的 5 条
 *     L2Q-empty-catch 已全部转 fixed（`--verify` 实测 fixed 5 / stillRed 0 / error 0），
 *     且 5 处均为「catch 体内写明理由 → R101-C1 判据放行」的有据静默（非代码行为退化），
 *     销账确认条件已满足。
 *   - 但 manifest 未销账（entries 仍 5 条）：`--verify` 永久 exit 1（closure.readyToClose=true
 *     却无终点），`gate-debt --coverage` 报 `stale 3`（3 个键不在债务 items 里）——
 *     复现闭环停在「待人工确认」，永不归零。
 *
 * 本判据钉死销账后的终态与护栏：
 *   1) 真 manifest 5 条已确认 fixed 条目全部销账 → entries=0；--verify exit 0，
 *      counts{entries:0, stillRed:0, fixed:0, error:0}；
 *   2) 销账证据留痕：manifest.closed 数组保留 5 个 slug 与销账理由（可追溯，非无痕清空）；
 *   3) 反向探针：临时把 1 条无据空 catch 写回 manifest entries，--verify 仍报 still-red（exit 0
 *      是「复现成立」语义而非通过）→ 证明 --verify exit 0 未被做成恒绿装饰。
 */
import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnGateSync } from '../helpers/spawn-retry.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const cliFile = path.join(repoRoot, 'scripts', 'review', 'repro-test.mjs');
const realManifest = path.join(repoRoot, 'docs', 'review', 'repro', 'manifest.json');
const RUN_TIMEOUT = 45_000;
const TEST_TIMEOUT = 180_000;

type ClosedEntry = { slug: string; closedAt?: string; reason?: string; spec?: { file: string; line: number; rule: string } };
type ManifestShape = { entries: unknown[]; closed?: ClosedEntry[]; counts?: Record<string, number> };

describe('R107-C1 · 复现判据销账闭环（R105-C2 / R106-C2）', () => {
  it('① 真 manifest 已销账清空：entries=0，closed 留痕 5 条含理由', () => {
    const m = JSON.parse(readFileSync(realManifest, 'utf8')) as ManifestShape;
    expect(m.entries).toEqual([]);
    expect(Array.isArray(m.closed)).toBe(true);
    // R109-C1 起 closed 还会收本轮的 15 条孤儿裁定（同数组、按 closedIn 分组）→
    // 本判据只管 R107-C1 这一组仍完整留痕（closed.length 总数另有 R109-C1 判据钉）。
    const r107 = m.closed!.filter((c) => (c as { closedIn?: string }).closedIn === 'R107-C1');
    expect(r107.length).toBe(5);
    for (const c of r107) {
      expect(typeof c.slug).toBe('string');
      expect(String(c.reason ?? '')).toContain('R106-C1');
    }
    // 生成快照 counts 口径不变（selected 5 = 生成时选中数，非当前在册数）
    expect(m.counts?.selected).toBe(5);
    expect(m.counts?.notRun).toBe(5);
    // 销账后读数单列，不改写生成快照（生成时刻 ≠ 当前态，两侧读数各记各的）
    expect(m.countsAfterClose).toEqual({ entries: 0, stillRed: 0, fixed: 0, error: 0 });
    expect(m.closedAt).toBeTruthy();
  });

  it('② 真 manifest `--verify` exit 0，counts 全 0（闭环归零，不再永久 exit 1）', () => {
    const r = spawnGateSync(process.execPath, [cliFile, '--verify', '--json'], {
      cwd: repoRoot,
      timeoutMs: RUN_TIMEOUT,
    });
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout) as { counts: { entries: number; stillRed: number; fixed: number; error: number } };
    expect(out.counts).toEqual({ entries: 0, stillRed: 0, fixed: 0, error: 0 });
  }, TEST_TIMEOUT);

  it('③ 反向探针：未修的无据空 catch 若仍在 entries，verify 仍判 still-red（非恒绿）', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'codelens-r107-'));
    const target = path.join(dir, 'bare.ts');
    writeFileSync(target, 'export function f(): number {\n  try { return 1; } catch {\n  }\n  return 0;\n}\n');
    const mf = path.join(dir, 'manifest.json');
    writeFileSync(
      mf,
      JSON.stringify({
        schema: 'codelens-repro-manifest/v1',
        entries: [
          {
            slug: 'probe-bare',
            spec: { schema: 'codelens-repro/v1', rule: 'L2Q-empty-catch', file: target, line: 2, symbol: 'f', kind: 'rule-hit' },
          },
        ],
      }),
    );
    const r = spawnGateSync(process.execPath, [cliFile, '--verify', '--manifest', mf, '--json'], {
      cwd: repoRoot,
      timeoutMs: RUN_TIMEOUT,
    });
    expect(r.status).toBe(0); // 全仍红 exit 0 = 复现成立
    const out = JSON.parse(r.stdout) as { counts: { stillRed: number }; entries: Array<{ state: string }> };
    expect(out.counts.stillRed).toBe(1);
    expect(out.entries[0]?.state).toBe('still-red');
  }, TEST_TIMEOUT);
});
