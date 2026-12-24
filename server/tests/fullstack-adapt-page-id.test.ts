/**
 * 轮 19 · R19-C5 判据：接口映射的 pageId 必须归属所属页面（= pageDesign.pageId）。
 *
 * 现状（改前）：buildInterfaceMappings 每条映射各自 randomUUID() → 映射不属于任何页面，
 * 与 page_designs.page_id 无关联（probe：design.pageId ≠ mapping.pageId）。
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

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-r19c5-'));
  mkdirSync(path.join(sandboxRoot, 'client/src/services'), { recursive: true });
  mkdirSync(path.join(sandboxRoot, 'client/src/pages'), { recursive: true });
  mkdirSync(path.join(sandboxRoot, 'server/src/routes'), { recursive: true });
  writeFileSync(path.join(sandboxRoot, 'client/src/pages/a.tsx'), '<Route path="/home" />\n', 'utf8');
  writeFileSync(path.join(sandboxRoot, 'client/src/services/api.ts'), "import axios from 'axios'; axios.get('/api/users');\n", 'utf8');
  writeFileSync(path.join(sandboxRoot, 'server/src/routes/users.ts'), "router.get('/api/users', (req,res)=>{});\n", 'utf8');
  repo = new AdaptRepository(db);
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('R19-C5 · 接口映射 pageId 归属页面', () => {
  it('所有 mapping.pageId 相等且等于 design.pageId', async () => {
    const svc = new PageDesignService(repo, config);
    const request: PageDesignRequest = {
      scope: 'client', granularity: '全站', pageType: '前端页面', designLanguage: 'zh-CN', adversarial: null,
    };
    const result = await svc.design(request, ctx());
    const design = result.pageDesign;
    expect(design.interfaceMappings.length).toBeGreaterThan(0);
    for (const m of design.interfaceMappings) {
      expect(m.pageId).toBe(design.pageId);
    }
  });

  it('pageId 非空且与 designId 不同（页面标识 ≠ 设计稿标识）', async () => {
    const svc = new PageDesignService(repo, config);
    const request: PageDesignRequest = {
      scope: 'client', granularity: '全站', pageType: '前端页面', designLanguage: 'zh-CN', adversarial: null,
    };
    const { pageDesign } = await svc.design(request, ctx());
    expect(pageDesign.pageId.length).toBeGreaterThan(0);
    expect(pageDesign.pageId).not.toBe(pageDesign.designId);
  });
});
