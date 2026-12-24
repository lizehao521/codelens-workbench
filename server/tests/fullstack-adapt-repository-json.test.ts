/**
 * 轮 19 · R19-C8 判据：adapt.repository 的 JSON 列解码必须降级，不得因单列脏数据抛 500。
 *
 * 现状（改前）：6 处裸 JSON.parse（dimension_coverage / component_structure /
 * interface_mappings / disputes / verdicts / diff_view）→ 脏列直接 SyntaxError。
 * 同仓 code-review 同位置已有 parseJsonOr（FIX(M-12)）。目标：坏 JSON 返回 fallback 不抛；好 JSON 正常。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { AdaptRepository } from '../src/services/fullstack-adapt/adapt.repository.js';
import type { AdaptPlan, PageDesign, AdaptMergeResult } from '../src/services/fullstack-adapt/types.js';

let db: Db;
let repo: AdaptRepository;

function plan(id: string): AdaptPlan {
  return {
    planId: id, scope: 'client', granularity: '前端层', adaptedAt: '2026-01-01T00:00:00.000Z',
    dimensionCoverage: {
      目录结构: '通过', 配置一致性: '通过', 接口契约: '通过', 依赖对齐: '通过', 路由映射: '通过',
    },
    status: '待确认',
  };
}

function design(id: string): PageDesign {
  return {
    designId: id, pageId: 'page-1', pageType: '前端页面', routePath: '/home',
    componentStructure: { layout: [], business: [], atomic: [] },
    interfaceMappings: [], designStatus: '待确认',
  };
}

function mergeResult(id: string): AdaptMergeResult {
  return {
    mergeId: id, planId: 'p-1', projectPath: 'client', changedProject: 'client',
    diffView: { additions: [], modifications: [], deletions: [] }, changeCount: 0, mergeStatus: '已合并',
  };
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  repo = new AdaptRepository(db);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  db.close();
  vi.restoreAllMocks();
});

describe('R19-C8 · 好 JSON 正常往返', () => {
  it('plan / design / merge / 对抗记录 正常读写', async () => {
    await repo.saveAdaptPlan(plan('p-1'));
    expect((await repo.getAdaptPlan('p-1'))!.dimensionCoverage['目录结构']).toBe('通过');
    await repo.savePageDesign(design('d-1'));
    expect((await repo.getPageDesign('d-1'))!.pageId).toBe('page-1');
    await repo.saveMergeResult(mergeResult('m-1'));
    expect((await repo.getMergeResultByPlan('p-1'))!.mergeStatus).toBe('已合并');
    await repo.saveAdversaryRecord(
      { enabled: true, roundLimit: 3, actualRounds: 1, converged: true, degraded: false, disputes: [], verdicts: [] },
      'p-1',
    );
    const rec = await repo.getAdversaryRecord('p-1');
    expect(rec!.roundLimit).toBe(3);
    expect(rec!.disputes).toEqual([]);
  });
});

describe('R19-C8 · 坏 JSON → 降级 fallback（不抛）', () => {
  it('adapt_plans.dimension_coverage 脏 → getAdaptPlan 不抛，coverage 降级 {}', async () => {
    await repo.saveAdaptPlan(plan('p-bad'));
    db.run(`UPDATE adapt_plans SET dimension_coverage = ? WHERE id = ?`, ['{bad', 'p-bad']);
    const got = await repo.getAdaptPlan('p-bad');
    expect(got).not.toBeNull();
    expect(got!.planId).toBe('p-bad');
    expect(got!.dimensionCoverage).toEqual({});
  });

  it('page_designs 的 component_structure / interface_mappings 脏 → getPageDesign 不抛 + fallback', async () => {
    await repo.savePageDesign(design('d-bad'));
    db.run(`UPDATE page_designs SET component_structure = ?, interface_mappings = ? WHERE id = ?`, ['not-json', '{', 'd-bad']);
    const got = await repo.getPageDesign('d-bad');
    expect(got).not.toBeNull();
    expect(got!.componentStructure).toEqual({ layout: [], business: [], atomic: [] });
    expect(got!.interfaceMappings).toEqual([]);
  });

  it('adapt_plans 的 disputes / verdicts 脏 → getAdversaryRecord 不抛 + []', async () => {
    await repo.saveAdaptPlan(plan('p-adv'));
    await repo.saveAdversaryRecord(
      { enabled: true, roundLimit: 3, actualRounds: 1, converged: true, degraded: false, disputes: [], verdicts: [] },
      'p-adv',
    );
    db.run(`UPDATE adapt_plans SET disputes = ?, verdicts = ? WHERE id = ?`, ['oops', '{{{', 'p-adv']);
    const rec = await repo.getAdversaryRecord('p-adv');
    expect(rec).not.toBeNull();
    expect(rec!.disputes).toEqual([]);
    expect(rec!.verdicts).toEqual([]);
  });

  it('adapt_merge_results.diff_view 脏 → getMergeResultByPlan 不抛 + 空视图', async () => {
    await repo.saveMergeResult(mergeResult('m-bad'));
    db.run(`UPDATE adapt_merge_results SET diff_view = ? WHERE id = ?`, ['<bad>', 'm-bad']);
    const got = await repo.getMergeResultByPlan('p-1');
    expect(got).not.toBeNull();
    expect(got!.diffView).toEqual({ additions: [], modifications: [], deletions: [] });
  });

  it('page_designs 对抗记录的 disputes / verdicts 脏 → getPageDesignAdversaryRecord 不抛 + []', async () => {
    await repo.savePageDesign(design('d-adv'));
    await repo.savePageDesignAdversaryRecord(
      { enabled: true, roundLimit: 3, actualRounds: 1, converged: true, degraded: false, disputes: [], verdicts: [] },
      'd-adv',
    );
    db.run(`UPDATE page_designs SET disputes = ?, verdicts = ? WHERE id = ?`, ['x', 'y', 'd-adv']);
    const rec = await repo.getPageDesignAdversaryRecord('d-adv');
    expect(rec).not.toBeNull();
    expect(rec!.disputes).toEqual([]);
    expect(rec!.verdicts).toEqual([]);
  });
});
