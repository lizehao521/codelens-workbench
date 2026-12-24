/**
 * 判据 · spec 四桶读数（R9-C3 · 修复读数撒谎）
 *
 * 缺陷背景：`scripts/rsi-tick.mjs` 曾用「spec 总数 − 候选数 − 作废数」反推「已完成」。
 * 而 `computeCandidateStats` 对「未知 status」（非 candidate / rejected / undefined，
 * 例如 `adopted`）是**保守忽略**的：它既不进候选、也不进作废、也不进 done。
 * 于是反推时它被算成「已完成」——读数替一份既没做完也没作废的 spec 说了谎。
 *
 * 本机真实数据（2026-12-22）：34 个 spec = 29 done/candidate + 2 rejected + 3 adopted。
 * 修前 rsi-tick 报「已完成 32」，修后报「已完成 29，已作废 2，未判定 3（adopted 3）」。
 *
 * 为什么放在 tests/scripts/ 而不是 tests/self-upgrade/：受保护清单（.self-upgrade/
 * baseline.json）把 tests/self-upgrade/rsi-tick-candidates.test.ts 纳入 fences；
 * 本判据是新增，落在非保护路径 → 不制造 protected 漂移（D4 不重锚）。
 */
import { describe, expect, it } from 'vitest';
import { computeCandidateStats, specBucketCounts } from '../../../scripts/lib/candidate-stats.mjs';

const spec = (file: string, status?: string) => ({ file, status });

describe('四桶显式化：未知 status 不得被反推成「已完成」（R9-C3）', () => {
  it('未知 status 单独成桶；四桶相加等于 spec 总数', () => {
    const stats = computeCandidateStats(
      [spec('weird.spec.json', 'archived'), spec('done.spec.json'), spec('dead.spec.json', 'rejected')],
      new Set(['done']),
    );
    const buckets = specBucketCounts(stats);
    expect(buckets.candidates).toBe(0);
    expect(buckets.done).toBe(1);
    expect(buckets.rejected).toBe(1);
    expect(buckets.unknown).toBe(1);
    expect(buckets.done + buckets.rejected + buckets.candidates + buckets.unknown).toBe(stats.total);
  });

  it('反向断言：旧的「总数 − 候选 − 作废」反推会把未知 status 读成已完成（所以必须显式成桶）', () => {
    const stats = computeCandidateStats([spec('weird.spec.json', 'archived')], new Set());
    // 旧算式读数（rsi-tick 修前用的就是它）—— 读成 1 道「已完成」，实际它既非候选也非已完成。
    expect(stats.total - stats.candidates - stats.rejectedCount).toBe(1);
    // 显式成桶后：完成 0、未判定 1。
    const buckets = specBucketCounts(stats);
    expect(buckets.done).toBe(0);
    expect(buckets.unknown).toBe(1);
  });

  it('真实数据形状（adopted 3 / rejected 2 / 其余 29）不得再被读成「已完成 32」', () => {
    const specs = [
      ...Array.from({ length: 29 }, (_, i) => spec(`d${i}.spec.json`, i === 0 ? undefined : 'candidate')),
      spec('r1.spec.json', 'rejected'),
      spec('r2.spec.json', 'rejected'),
      spec('a1.spec.json', 'adopted'),
      spec('a2.spec.json', 'adopted'),
      spec('a3.spec.json', 'adopted'),
    ];
    const doneIds = new Set(Array.from({ length: 29 }, (_, i) => `d${i}`));
    const buckets = specBucketCounts(computeCandidateStats(specs, doneIds));
    expect(buckets.done).toBe(29);
    expect(buckets.rejected).toBe(2);
    expect(buckets.unknown).toBe(3);
    expect(buckets.candidates).toBe(0);
    // 反向：反推口径会给出 32（= 34 − 0 − 2），把 3 个 adopted 吞成「已完成」。
    expect(specs.length - buckets.candidates - buckets.rejected).toBe(32);
  });

  it('无未知 status 时四桶与旧读数一致（不回归）', () => {
    const stats = computeCandidateStats(
      [spec('a.spec.json', 'candidate'), spec('b.spec.json', 'rejected'), spec('c.spec.json')],
      new Set(['c']),
    );
    const buckets = specBucketCounts(stats);
    expect(buckets.unknown).toBe(0);
    expect(buckets.done).toBe(stats.total - stats.candidates - stats.rejectedCount);
  });
});
