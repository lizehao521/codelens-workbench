/**
 * 轮 19 · R19-C2 判据：page-design 的 ROUTE_CONFLICT 必须真的可达。
 *
 * 现状（改前）：inferRoutes 把路由塞进 Set → 重复路径被去重 → `ROUTE_CONFLICT`
 * 分支不可达（既有 page-design.test.ts 的那条用例靠 `expect.fail('应抛 ROUTE_CONFLICT')`
 * 被自己的 catch 吞掉，属假绿）。
 * 目标：同路径出现 ≥2 次（同文件或跨文件）→ 抛 ROUTE_CONFLICT；唯一路径正常出稿。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { AdaptRepository } from '../src/services/fullstack-adapt/adapt.repository.js';
import { PageDesignService } from '../src/services/fullstack-adapt/page-design.service.js';
import { loadAdaptConfig } from '../src/services/fullstack-adapt/config.js';
import type { PageDesignExecutionContext, PageDesignRequest } from '../src/services/fullstack-adapt/types.js';

const config = loadAdaptConfig({});
let db: Db;
let sandboxRoot: string;
let repo: AdaptRepository;

function ctx(): PageDesignExecutionContext {
  return { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} };
}

function req(): PageDesignRequest {
  return { scope: 'client', granularity: '单页面', pageType: '前端页面', designLanguage: 'zh-CN', adversarial: null };
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-r19c2-'));
  mkdirSync(path.join(sandboxRoot, 'client/src/pages'), { recursive: true });
  repo = new AdaptRepository(db);
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('R19-C2 · ROUTE_CONFLICT 可达', () => {
  it('同一文件同一路径出现两次 → 抛 ROUTE_CONFLICT', async () => {
    writeFileSync(path.join(sandboxRoot, 'client/src/pages/a.tsx'), '<Route path="/home" />\n<Route path="/home" />\n', 'utf8');
    const svc = new PageDesignService(repo, config);
    await expect(svc.design(req(), ctx())).rejects.toThrow('ROUTE_CONFLICT');
  });

  it('跨文件同一路径 → 抛 ROUTE_CONFLICT', async () => {
    writeFileSync(path.join(sandboxRoot, 'client/src/pages/a.tsx'), '<Route path="/home" />\n', 'utf8');
    writeFileSync(path.join(sandboxRoot, 'client/src/pages/b.tsx'), '<Route path="/home" />\n', 'utf8');
    const svc = new PageDesignService(repo, config);
    await expect(svc.design(req(), ctx())).rejects.toThrow('ROUTE_CONFLICT');
  });

  it('路径全唯一 → 正常出稿（不误报）', async () => {
    writeFileSync(path.join(sandboxRoot, 'client/src/pages/a.tsx'), '<Route path="/home" />\n<Route path="/about" />\n', 'utf8');
    const svc = new PageDesignService(repo, config);
    const result = await svc.design(req(), ctx());
    expect(result.pageDesign.routePath).toBe('/home');
    expect(result.pageDesign.designStatus).toBe('待确认');
  });
});
