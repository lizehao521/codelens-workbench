/**
 * 轮 19 · R19-C7 判据：对抗模式下页面设计的对抗记录必须落 page_designs 并可读回。
 *
 * 现状（改前）：adversarialDesign 调 `saveAdversaryRecord(record, designId)` →
 * `UPDATE adapt_plans WHERE id = designId`（0 行受影响）→ 记录静默丢失、读回恒 null。
 * 目标：page_designs 增列（迁移 022）+ 存取接线，record 读回一致（DB 层可查）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL, applyMigrations } from '../src/repositories/schema.js';
import { AdaptRepository } from '../src/services/fullstack-adapt/adapt.repository.js';
import { PageDesignService } from '../src/services/fullstack-adapt/page-design.service.js';
import { FullstackAdversaryService } from '../src/services/fullstack-adapt/fullstack-adversary.service.js';
import { loadAdaptConfig } from '../src/services/fullstack-adapt/config.js';
import type { OpenAICompatibleAdapter } from '../src/providers/openai-compatible.adapter.js';
import type { Usage } from '../src/types/index.js';
import type { PageDesignExecutionContext, PageDesignRequest } from '../src/services/fullstack-adapt/types.js';

const config = loadAdaptConfig({});
const creds = { baseUrl: 'https://test', apiKey: 'k', model: 'm' };
let db: Db;
let sandboxRoot: string;

function ctx(): PageDesignExecutionContext {
  return { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} };
}

function makeAdapter(responses: readonly string[]): OpenAICompatibleAdapter {
  const usage: Usage = { promptTokens: 0, completionTokens: 0 };
  const idx = { i: 0 };
  return {
    chat: vi.fn().mockImplementation(async () => {
      const content = responses[idx.i] ?? '{}';
      idx.i += 1;
      return { content, finishReason: 'stop', usage, toolCalls: [] };
    }),
  } as unknown as OpenAICompatibleAdapter;
}

function advReq(): PageDesignRequest {
  return {
    scope: 'client', granularity: '全站', pageType: '前端页面', designLanguage: 'zh-CN',
    adversarial: { enabled: true, rounds: 3, disputeThreshold: 20 },
  };
}

const DESIGN_JSON = '{"pageDesign":{"pageId":"page-1","routePath":"/home"}}';

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-r19c7-'));
  mkdirSync(path.join(sandboxRoot, 'client/src/pages'), { recursive: true });
  writeFileSync(path.join(sandboxRoot, 'client/src/pages/a.tsx'), '<Route path="/home" />\n', 'utf8');
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('R19-C7 · 页面设计对抗记录落 page_designs 且读回一致', () => {
  it('收敛路径：record 读回一致 + adversaryRecordId 回填（DB 层可查）', async () => {
    const repo = new AdaptRepository(db);
    const adapter = makeAdapter([DESIGN_JSON, '{"disputes":[]}']);
    const adversary = new FullstackAdversaryService(config, adapter, creds, { concurrentSupported: true });
    const svc = new PageDesignService(repo, config, adversary);
    const result = await svc.design(advReq(), ctx());
    const designId = result.pageDesign.designId;
    const rec = await repo.getPageDesignAdversaryRecord(designId);
    expect(rec).not.toBeNull();
    expect(rec!.enabled).toBe(true);
    expect(rec!.roundLimit).toBe(3);
    expect(rec!.actualRounds).toBe(1);
    expect(rec!.converged).toBe(true);
    expect(rec!.degraded).toBe(false);
    expect(rec!.disputes).toEqual([]);
    expect(rec!.verdicts).toEqual([]);
    // 回填：page_designs.adversary_record_id 与返回对象一致
    const stored = await repo.getPageDesign(designId);
    expect(stored!.adversaryRecordId).toBeTruthy();
    expect(result.pageDesign.adversaryRecordId).toBe(stored!.adversaryRecordId);
    // DB 层直接查列值
    const row = db.get<{ adversary_record_id: string; adversary_enabled: number; adversary_converged: number; adversary_round_limit: number }>(
      'SELECT adversary_record_id, adversary_enabled, adversary_converged, adversary_round_limit FROM page_designs WHERE id = ?',
      [designId],
    );
    expect(row!.adversary_record_id).toBe(stored!.adversaryRecordId);
    expect(row!.adversary_enabled).toBe(1);
    expect(row!.adversary_converged).toBe(1);
    expect(row!.adversary_round_limit).toBe(3);
  });

  it('有争议路径：disputes / verdicts JSON 往返一致', async () => {
    const repo = new AdaptRepository(db);
    const adapter = makeAdapter([
      DESIGN_JSON,
      '{"disputes":[{"filePath":"a.tsx","line":1,"challenger":"对抗设计员","reason":"r","associatedItem":"i"}]}',
      '{"responses":[{"index":0,"outcome":"维持"}]}',
      '{"disputes":[]}',
    ]);
    const adversary = new FullstackAdversaryService(config, adapter, creds, { concurrentSupported: true });
    const svc = new PageDesignService(repo, config, adversary);
    const result = await svc.design(advReq(), ctx());
    const rec = await repo.getPageDesignAdversaryRecord(result.pageDesign.designId);
    expect(rec).not.toBeNull();
    expect(rec!.disputes).toHaveLength(1);
    expect(rec!.disputes[0]!.reason).toBe('r');
    expect(rec!.verdicts).toHaveLength(1);
    expect(rec!.verdicts[0]!.outcome).toBe('维持');
  });
});

describe('R19-C7 · 迁移 022：旧库 page_designs 补列 + 幂等', () => {
  const LEGACY_PAGE_DESIGNS = `CREATE TABLE page_designs (
    id TEXT PRIMARY KEY,
    page_id TEXT NOT NULL,
    page_type TEXT NOT NULL,
    route_path TEXT NOT NULL,
    component_structure TEXT NOT NULL,
    interface_mappings TEXT NOT NULL,
    design_status TEXT NOT NULL DEFAULT '待确认' CHECK (design_status IN ('待确认', '已确认', '已落地', '已冲突')),
    adversary_record_id TEXT
  )`;

  it('旧库（无 adversary_* 列）→ applyMigrations 补列 + 记账 22；二次调用幂等', () => {
    db.exec('DROP TABLE page_designs');
    db.exec(LEGACY_PAGE_DESIGNS);
    const applied1 = applyMigrations(db);
    expect(applied1).toContain(22);
    const cols = db.all<{ name: string }>('PRAGMA table_info(page_designs)').map((c) => c.name);
    for (const c of ['adversary_enabled', 'adversary_round_limit', 'adversary_actual_rounds', 'adversary_converged', 'adversary_degraded', 'disputes', 'verdicts']) {
      expect(cols).toContain(c);
    }
    const applied2 = applyMigrations(db);
    expect(applied2).not.toContain(22);
    expect(applied2).toEqual([]);
  });

  it('新库（SCHEMA_SQL）自带列：applyMigrations 记账 22 一次', () => {
    const applied = applyMigrations(db);
    expect(applied.filter((v) => v === 22)).toHaveLength(1);
    const cols = db.all<{ name: string }>('PRAGMA table_info(page_designs)').map((c) => c.name);
    expect(cols).toContain('adversary_enabled');
  });
});
