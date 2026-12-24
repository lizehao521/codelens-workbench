/**
 * R10-C6 · resolveRunTarget 解析链判据（表驱动）。
 *
 * 背景：主动型 run（A 例行任务 / B 提案 approve）没有请求体里的 provider+model，
 * 全靠 run-target.ts 的 4 条解析链：env 显式 → 最近会话 → registry 首个 → 占位。
 * 此前全仓零测试（`resolveRunTarget` / `ROUTINE_PROVIDER` / `ROUTINE_MODEL` 在 tests/ 0 命中）。
 *
 * 覆盖：① env 全配（压过最近会话）；② 只配 provider → defaultModel；
 * ③ env provider 未知 → 忽略回落；④ 最近会话（已知 provider）；④b 最近会话 provider 未知 → 跳过；
 * ⑤ 冷启动（无会话）→ registry 首个；⑥ 空白 env 不生效。
 *
 * 说明（R16-C3 / P-18）：最后「registry 为空 → 占位 deepseek/deepseek-v3」这一档在静态 registry
 * （9 家）下生产不可达；已抽成导出的纯函数 `pickProviderTarget(providers)`，直接以空表/缺省
 * defaultModel/空 models 判据覆盖（不再只留注释）。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL, applyMigrations } from '../src/repositories/schema.js';
import { SessionRepository } from '../src/services/memory/session.repository.js';
import { getProvider, listProviders } from '../src/providers/registry.js';
import {
  FALLBACK_RUN_TARGET,
  pickProviderTarget,
  resolveRunTarget,
} from '../src/services/proactive/run-target.js';

let dir: string;
let db: Db;
let sessions: SessionRepository;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'codelens-run-target-'));
  db = createDb(path.join(dir, 'run-target.db'));
  db.exec(SCHEMA_SQL);
  applyMigrations(db);
  sessions = new SessionRepository(db);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('resolveRunTarget（主动型 run 的模型解析链）', () => {
  it('① env 显式全配 → 原样采用（压过最近会话）', () => {
    sessions.create({ provider: 'zhipu', model: 'glm-4-flash' });
    const t = resolveRunTarget(db, { ROUTINE_PROVIDER: 'openai', ROUTINE_MODEL: 'gpt-4o-mini' });
    expect(t).toEqual({ provider: 'openai', model: 'gpt-4o-mini' });
  });

  it('② env 只配 provider → model 取该 provider 的 defaultModel', () => {
    const t = resolveRunTarget(db, { ROUTINE_PROVIDER: 'openai' });
    expect(t.provider).toBe('openai');
    expect(t.model).toBe(getProvider('openai')?.defaultModel);
    expect(t.model).not.toBe('');
  });

  it('③ env provider 未知 → 忽略并回落到最近会话', () => {
    sessions.create({ provider: 'zhipu', model: 'glm-4-flash' });
    const t = resolveRunTarget(db, { ROUTINE_PROVIDER: 'no-such-provider' });
    expect(t).toEqual({ provider: 'zhipu', model: 'glm-4-flash' });
  });

  it('④ 最近会话（provider 已知）→ 用它', () => {
    sessions.create({ provider: 'deepseek', model: 'deepseek-r1' });
    const t = resolveRunTarget(db, {});
    expect(t).toEqual({ provider: 'deepseek', model: 'deepseek-r1' });
  });

  it('④b 最近会话 provider 未知 → 跳过，回落 registry 首个 provider', () => {
    sessions.create({ provider: 'ghost', model: 'ghost-model' });
    const first = listProviders()[0];
    const t = resolveRunTarget(db, {});
    expect(t.provider).toBe(first.id);
    expect(t.model).toBe(first.defaultModel || first.models[0]?.id || '');
  });

  it('⑤ 冷启动（无会话）→ registry 首个 provider 的 defaultModel', () => {
    const first = listProviders()[0];
    const t = resolveRunTarget(db, {});
    expect(t).toEqual({ provider: first.id, model: first.defaultModel });
  });

  it('⑥ 空白 env 不生效（回落链照走）', () => {
    const first = listProviders()[0];
    const t = resolveRunTarget(db, { ROUTINE_PROVIDER: '   ' });
    expect(t.provider).toBe(first.id);
  });
});

describe('R16-C3 pickProviderTarget（占位分支可测化 · P-18）', () => {
  it('registry 为空 → 占位 deepseek/deepseek-v3（「永不抛」的最后一档）', () => {
    expect(pickProviderTarget([])).toEqual({ provider: 'deepseek', model: 'deepseek-v3' });
    expect(FALLBACK_RUN_TARGET).toEqual({ provider: 'deepseek', model: 'deepseek-v3' });
  });

  it('非空表 → 取首个 provider 的 defaultModel（缺省则首个 model，再缺则空串）', () => {
    const first = listProviders()[0]!;
    expect(pickProviderTarget(listProviders())).toEqual({
      provider: first.id,
      model: first.defaultModel || first.models[0]?.id || '',
    });
    expect(
      pickProviderTarget([
        { ...first, id: 'no-default', defaultModel: '', models: [{ id: `m-${first.id}`, name: 'M' }] },
      ]),
    ).toEqual({ provider: 'no-default', model: `m-${first.id}` });
    expect(
      pickProviderTarget([{ ...first, id: 'no-models', defaultModel: '', models: [] }]),
    ).toEqual({ provider: 'no-models', model: '' });
  });

  it('返回新对象（调用方改它不影响后续调用）', () => {
    const a = pickProviderTarget([]);
    a.provider = 'mutated';
    expect(pickProviderTarget([])).toEqual({ provider: 'deepseek', model: 'deepseek-v3' });
  });
});
