// 主动型（A 例行任务 / B 工作提案）的**装配层**接线测试。
//
// 单测覆盖的是 service 内部行为（proactive-routines / proactive-proposals）；
// 本文件只回答另一个问题：**装配层有没有把它们接上线** ——
//   表建出来了没有（migration 021 + REQUIRED_TABLES）、路由挂到 /api/v1 了没有、
//   默认行为是不是「零行为」（表里只有一条 disabled 的内建扫描 routine）、
//   cron 非法走 HTTP 是不是 400、预算端点是不是 {used, limit, day}。
//
// 装配层的错（漏挂路由、路径被 :id 吃掉、迁移没记账）单测看不见：service 全绿而端点是 404。

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { createRuntime, type Runtime } from '../src/runtime.js';
import { REQUIRED_TABLES } from '../src/repositories/schema-tables.js';

describe('主动型装配接线（routines / proposals）', () => {
  let runtime: Runtime;
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-proactive-'));
    runtime = createRuntime({ dbPath: path.join(tmpRoot, 'proactive.db') });
  });

  afterEach(async () => {
    await runtime.close();
    try {
      rmSync(tmpRoot, { recursive: true, force: true });
    } catch {
      /* 清理失败不影响结论 */
    }
  });

  it('表与迁移：routines / work_proposals 在必需表名单里，version=21 已记账', () => {
    expect(REQUIRED_TABLES).toContain('routines');
    expect(REQUIRED_TABLES).toContain('work_proposals');
    const row = runtime.db.get<{ name: string }>('SELECT name FROM schema_migrations WHERE version = 21');
    expect(row?.name).toBe('021-proactive-routines-proposals');
  });

  it('默认零行为：只有一条 disabled 的内建扫描 routine，调度器未被 app 自动启动', async () => {
    expect(runtime.proactive.scheduler.isStarted).toBe(false); // createApp 不启动定时器（仅主模块块启动）
    const res = await request(createApp({ runtime })).get('/api/v1/routines');
    expect(res.status).toBe(200);
    const items = res.body.items as Array<{ title: string; enabled: boolean; cron: string }>;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: '每日工作提案扫描', cron: '0 9 * * *', enabled: false });
  });

  it('POST /routines：非法 cron → 400（带原因）；合法 → 201 且 nextRunAt 有值', async () => {
    const app = createApp({ runtime });
    const bad = await request(app).post('/api/v1/routines').send({ title: 'x', prompt: 'y', cron: '*/0 * * * *' });
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.body)).toMatch(/cron/);

    const ok = await request(app).post('/api/v1/routines').send({ title: '每分钟', prompt: 'ping', cron: '* * * * *' });
    expect(ok.status).toBe(201);
    expect(ok.body.routine.nextRunAt).toBeTypeOf('number');

    const list = await request(app).get('/api/v1/routines');
    expect(list.body.items).toHaveLength(2);
  });

  it('GET /routines/budget → {used, limit, day}', async () => {
    const res = await request(createApp({ runtime })).get('/api/v1/routines/budget');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ used: 0, limit: 50_000 });
    expect(res.body.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('POST /proposals/generate → 201；approve 不存在的 id → 404（不触发任何 run）', async () => {
    const app = createApp({ runtime });
    const generated = await request(app).post('/api/v1/proposals/generate').send({});
    expect(generated.status).toBe(201);
    expect(Array.isArray(generated.body.created)).toBe(true);
    // 生成出来的都必须是待批（硬闸 1）
    for (const item of generated.body.created as Array<{ status: string }>) {
      expect(item.status).toBe('pending');
    }
    const missing = await request(app).post('/api/v1/proposals/does-not-exist/approve').send({});
    expect(missing.status).toBe(404);
  });
});
