/**
 * 轮 27 · UI 插件后端 API（plugins.controller）首份行为判据。
 * 轮 28 补强（R28-C2/C3/C4）：错误形状统一为 AppError、写盘失败留痕、create id 同毫秒不撞。
 *
 * 背景：插件后端 5 端点此前 **0 行为判据**（只有 protected 的 management-surface-wiring
 * 静态断言挂闸），且持久化路径由 import.meta.url 硬推导 —— 任何测试都会写仓库里的
 * server/config/plugins.json，所以一直没人敢写判据。轮 27 给构造器加了 configPath 注入
 * （缺省不变），本文件全程用临时目录，绝不碰仓库文件。
 *
 * 钉住（首跑红 → 绿）：
 *  1. toggle 未知 id 必须 PLUGIN_NOT_FOUND 404（旧实现回 200 且把未知 id 写进 enabled ——
 *     假成功 + 配置污染；list 只遍历 customPlugins，该键永远看不到）；
 *  2. create 与 import 同一 manifest 同口径：panel id 也要过 PLUGIN_ID_RE 字符集
 *     （旧 create 只查长度 → 同一个 manifest 两条入口两种结论）。
 * 轮 28（红 → 绿）：
 *  3. importJson 校验失败 / 重复 id 抛 AppError（VALIDATION_ERROR 400 / PLUGIN_ID_EXISTS 409），
 *     与 create/remove/toggle 同错误形状（旧实现回 `{ok:false,error:<string|{code,message}>}`）；
 *  4. create 的 id 同毫秒两次创建不撞（Date.now 固定时旧实现生成同一个 `custom-<base36>` 后者覆盖前者）；
 *  5. persist 写盘失败必须留观测痕迹（console.error），不再被 `catch {}` 静默吞掉（201 行为保持）。
 * 另锁住既有行为：create/list/remove/importJson、落盘 round-trip、校验失败 400、重复 id 409。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/plugins-controller.test.ts
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Request, Response } from 'express';
import { PluginsController } from '../src/controllers/plugins.controller.js';
import { AppError } from '../src/utils/errors.js';

const REPO_CONFIG = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'config', 'plugins.json');
const REPO_CONFIG_BEFORE = existsSync(REPO_CONFIG) ? readFileSync(REPO_CONFIG, 'utf8') : null;

interface Captured {
  status?: number;
  body?: Record<string, unknown>;
}

function fakeRes(): { res: Response; captured: Captured } {
  const captured: Captured = {};
  const res = {
    status(code: number) {
      captured.status = code;
      return this;
    },
    json(body: Record<string, unknown>) {
      captured.body = body;
      return this;
    },
  } as unknown as Response;
  return { res, captured };
}

function reqOf(params: Record<string, string>, body?: unknown): Request {
  return { params, body } as unknown as Request;
}

function manifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'demo-plugin',
    name: '演示插件',
    version: '1.0.0',
    description: '演示用的声明式插件',
    panels: [{ id: 'main', title: '常用动作', items: [{ label: '填草稿', prompt: '帮我总结这段' }] }],
    ...overrides,
  };
}

function createBody(): Record<string, unknown> {
  return {
    name: '演示插件',
    description: '演示用',
    panels: [{ id: 'main', title: '常用动作', items: [{ label: '填草稿', prompt: '帮我总结这段' }] }],
  };
}

describe('UI 插件后端 API（plugins.controller · 轮 27 首份判据）', () => {
  let tmp: string;
  let configPath: string;
  let controller: PluginsController;

  beforeEach(() => {
    tmp = mkdtempSync(path.join(tmpdir(), 'codelens-plugins-'));
    configPath = path.join(tmp, 'plugins.json');
    controller = new PluginsController({ configPath });
  });

  afterEach(() => {
    try {
      rmSync(tmp, { recursive: true, force: true });
    } catch {
      /* 清理失败不影响用例 */
    }
  });

  function listPlugins(): Array<Record<string, unknown>> {
    const { res, captured } = fakeRes();
    controller.list(reqOf({}), res);
    return captured.body?.plugins as Array<Record<string, unknown>>;
  }

  function disk(): { custom: Array<Record<string, unknown>>; enabled: Record<string, boolean> } {
    return JSON.parse(readFileSync(configPath, 'utf8')) as {
      custom: Array<Record<string, unknown>>;
      enabled: Record<string, boolean>;
    };
  }

  it('空库：list 返回空数组（不造数据）', () => {
    expect(listPlugins()).toEqual([]);
  });

  it('create：201 + list 可见 + enabled=true + 落盘', () => {
    const { res, captured } = fakeRes();
    controller.create(reqOf({}, createBody()), res);
    expect(captured.status).toBe(201);
    const plugin = captured.body?.plugin as Record<string, unknown>;
    expect(plugin.enabled).toBe(true);
    expect(String(plugin.id)).toMatch(/^custom-/);
    expect(listPlugins()).toHaveLength(1);
    expect(listPlugins()[0]!.name).toBe('演示插件');
    expect(disk().custom).toHaveLength(1);
  });

  it('create：缺 panels → VALIDATION_ERROR 400', () => {
    let thrown: unknown;
    try {
      controller.create(reqOf({}, { name: 'x' }), fakeRes().res);
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(AppError);
    expect((thrown as AppError).code).toBe('VALIDATION_ERROR');
    expect((thrown as AppError).status).toBe(400);
  });

  it('create：panel id 非法字符 → VALIDATION_ERROR 400（与 import 的 PLUGIN_ID_RE 同口径）', () => {
    const bad = createBody();
    (bad.panels as Array<Record<string, unknown>>)[0]!.id = 'Bad Panel ID';
    let thrown: unknown;
    try {
      controller.create(reqOf({}, bad), fakeRes().res);
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(AppError);
    expect((thrown as AppError).code).toBe('VALIDATION_ERROR');
    expect((thrown as AppError).status).toBe(400);
    expect(listPlugins()).toEqual([]);
  });

  it('toggle：已有插件翻转并落盘', () => {
    controller.create(reqOf({}, createBody()), fakeRes().res);
    const id = String(listPlugins()[0]!.id);
    const { res, captured } = fakeRes();
    controller.toggle(reqOf({ id }), res);
    expect(captured.body).toEqual({ id, enabled: false });
    expect(disk().enabled[id]).toBe(false);
    const { res: res2, captured: cap2 } = fakeRes();
    controller.toggle(reqOf({ id }), res2);
    expect(cap2.body).toEqual({ id, enabled: true });
  });

  it('toggle 未知 id：PLUGIN_NOT_FOUND 404，且不写盘（不污染 enabled）', () => {
    let thrown: unknown;
    try {
      controller.toggle(reqOf({ id: 'ghost-plugin' }), fakeRes().res);
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(AppError);
    expect((thrown as AppError).code).toBe('PLUGIN_NOT_FOUND');
    expect((thrown as AppError).status).toBe(404);
    expect(existsSync(configPath) ? disk().enabled : {}).not.toHaveProperty('ghost-plugin');
  });

  it('remove：已有 → 删除 + 落盘；未知 → 404', () => {
    controller.create(reqOf({}, createBody()), fakeRes().res);
    const id = String(listPlugins()[0]!.id);
    const { res, captured } = fakeRes();
    controller.remove(reqOf({ id }), res);
    expect(captured.body).toEqual({ deleted: true, id });
    expect(listPlugins()).toEqual([]);
    expect(disk().custom).toEqual([]);

    let thrown: unknown;
    try {
      controller.remove(reqOf({ id: 'ghost-plugin' }), fakeRes().res);
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(AppError);
    expect((thrown as AppError).code).toBe('PLUGIN_NOT_FOUND');
    expect((thrown as AppError).status).toBe(404);
  });

  it('importJson：合法 manifest → 201 + 可 list', () => {
    const { res, captured } = fakeRes();
    controller.importJson(reqOf({}, manifest()), res);
    expect(captured.status).toBe(201);
    expect((captured.body?.plugin as Record<string, unknown>).id).toBe('demo-plugin');
    expect(listPlugins().map((p) => p.id)).toEqual(['demo-plugin']);
  });

  it('importJson：重复 id → PLUGIN_ID_EXISTS 409；非法 manifest → VALIDATION_ERROR 400（R28-C2：与 create/remove/toggle 同错误形状）', () => {
    controller.importJson(reqOf({}, manifest()), fakeRes().res);
    let dup: unknown;
    try {
      controller.importJson(reqOf({}, manifest()), fakeRes().res);
    } catch (err) {
      dup = err;
    }
    expect(dup).toBeInstanceOf(AppError);
    expect((dup as AppError).code).toBe('PLUGIN_ID_EXISTS');
    expect((dup as AppError).status).toBe(409);

    let bad: unknown;
    try {
      controller.importJson(reqOf({}, { id: 'x' }), fakeRes().res);
    } catch (err) {
      bad = err;
    }
    expect(bad).toBeInstanceOf(AppError);
    expect((bad as AppError).code).toBe('VALIDATION_ERROR');
    expect((bad as AppError).status).toBe(400);
    expect(listPlugins()).toHaveLength(1);
  });

  it('落盘 round-trip：新 controller 同 configPath 读回上次状态（重启不丢）', () => {
    controller.importJson(reqOf({}, manifest()), fakeRes().res);
    controller.toggle(reqOf({ id: 'demo-plugin' }), fakeRes().res);
    const reborn = new PluginsController({ configPath });
    const { res, captured } = fakeRes();
    reborn.list(reqOf({}), res);
    const plugins = captured.body?.plugins as Array<Record<string, unknown>>;
    expect(plugins).toHaveLength(1);
    expect(plugins[0]!.id).toBe('demo-plugin');
    expect(plugins[0]!.enabled).toBe(false);
  });

  it('create：同一毫秒两次创建不撞 id（Date.now 固定也各自独立，不互相覆盖）', () => {
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    try {
      const first = fakeRes();
      controller.create(reqOf({}, createBody()), first.res);
      const second = fakeRes();
      controller.create(reqOf({}, createBody()), second.res);
      const id1 = String((first.captured.body?.plugin as Record<string, unknown>).id);
      const id2 = String((second.captured.body?.plugin as Record<string, unknown>).id);
      expect(id1).not.toBe(id2);
      expect(listPlugins()).toHaveLength(2);
      expect(disk().custom).toHaveLength(2);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('写盘失败：留观测痕迹（console.error），不再静默吞；201 行为保持（R28-C3）', () => {
    const blocked = path.join(tmp, 'blocked-as-dir');
    mkdirSync(blocked);
    const broken = new PluginsController({ configPath: blocked });
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { res, captured } = fakeRes();
      broken.create(reqOf({}, createBody()), res);
      expect(captured.status).toBe(201);
      expect(errSpy.mock.calls.length).toBeGreaterThan(0);
      expect(String(errSpy.mock.calls[0]![0])).toContain('[plugins]');
    } finally {
      errSpy.mockRestore();
    }
  });

  it('注入隔离：本文件全程不触碰仓库 server/config/plugins.json', () => {
    controller.create(reqOf({}, createBody()), fakeRes().res);
    const after = existsSync(REPO_CONFIG) ? readFileSync(REPO_CONFIG, 'utf8') : null;
    expect(after).toBe(REPO_CONFIG_BEFORE);
  });
});
