/**
 * 批次 3.3 · F-16 any 收窄判据（四处真实 any 收窄后的行为边界）。
 *
 * 锁定三件事：
 *  1. `buildEvalSummary` 对畸形 / 缺字段的 verdict 输入不崩，缺省值与收窄前一致
 *     （`{}`、`data: null`、字段类型错、data 是原始值 / 数组）。
 *  2. `buildRsiOverview` 的输出 JSON 字段集合与键序逐字不变（对外 API 响应体），
 *     且 data_json 为脏值 / 原始值 / 数组 / 空对象时不把看板打成 500。
 *  3. `ledger-migrate` 的 `parsed` 收窄三条路径：合法 JSON / 非法 JSON / 非对象 JSON。
 *  4. `RsiController.overview` 的 catch 收窄：Error / 带字符串 message 的对象 / 其他值。
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Request, Response } from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRuntime, type Runtime } from '../src/runtime.js';
import type { Db } from '../src/repositories/db.js';
import { buildEvalSummary, buildRsiOverview } from '../src/services/rsi/rsi-overview.service.js';
import { stampMissingHashVersion } from '../src/services/rsi/ledger-migrate.js';
import { RsiController } from '../src/controllers/rsi.controller.js';

type VerdictInput = Parameters<typeof buildEvalSummary>[0][number];

function verdict(over: Partial<VerdictInput> = {}): VerdictInput {
  return {
    run_id: 1,
    layer: 'L1',
    criterion: 'task.test_pass_rate',
    status: 'fail',
    score: 0.5,
    detail: 'd',
    ...over,
  };
}

describe('buildEvalSummary · 畸形输入不崩', () => {
  it('空对象 verdict / 缺字段 verdict 被跳过或按缺省值降级，不抛错', () => {
    // 畸形输入：刻意构造缺字段对象（不用 any 类型断言，用单层类型断言表达「非完整行」）
    const empty = {} as VerdictInput;
    expect(buildEvalSummary([empty], [])).toBeNull();
    const missingData = verdict({ data: undefined });
    const out = buildEvalSummary([missingData], []);
    expect(out).toMatchObject({ source: 'detail_only', passed: null, total: null, suites: [] });
  });

  it('data 为 null / 空对象 / 原始值 / 数组时都不崩', () => {
    expect(buildEvalSummary([verdict({ data: null })], [])).toMatchObject({ source: 'detail_only' });
    expect(buildEvalSummary([verdict({ data: {} })], [])).toMatchObject({
      source: 'structured',
      passed: null,
      total: null,
      denominator: null,
      suites: [],
      evalSetFingerprint: null,
      failureKinds: {},
      samples: 1,
      reliability: 'unmeasured',
    });
    // 真值原始值 / 数组：source 仍为 structured（与原 `data ? ...` 判定一致），字段全部走缺省
    for (const data of ['oops', 42, [], [1, 2]]) {
      const out = buildEvalSummary([verdict({ data })], []);
      expect(out).toMatchObject({ source: 'structured', passed: null, total: null, suites: [] });
    }
    // 假值原始值：退化为 detail_only（与原 `?? null` + 真值判定一致）
    for (const data of [0, false, '']) {
      expect(buildEvalSummary([verdict({ data })], [])).toMatchObject({ source: 'detail_only' });
    }
  });

  it('字段类型错时不编造数字：非 number 一律 null，非数组/非对象走缺省', () => {
    const data = {
      passed: '38',
      total: null,
      denominator: '110',
      suites: 'not-an-array',
      failureKinds: [1, 2],
      evalSetFingerprint: 7,
      reliability: 5,
      samples: 'many',
    };
    const out = buildEvalSummary([verdict({ data })], []);
    expect(out).toMatchObject({
      source: 'structured',
      passed: null,
      total: null,
      denominator: null,
      suites: [],
      failureKinds: {},
      evalSetFingerprint: null,
      samples: 1,
      reliability: 'unmeasured',
    });
  });

  it('score / detail 为非 number / 非 string 时原样透出，measuredAt 按 run_id 查找', () => {
    const bad = { run_id: 7, criterion: 'task.test_pass_rate', status: 'pass', score: 'not-a-number' } as unknown as VerdictInput;
    const out = buildEvalSummary([bad], [{ id: 7, created_at: 123 }]);
    expect(out).toMatchObject({ runId: 7, status: 'pass', score: 'not-a-number', measuredAt: 123 });
    expect(buildEvalSummary([verdict({ run_id: 9 })], [{ id: 7, created_at: 123 }])).toMatchObject({ measuredAt: null });
  });
});

const SESSION_ID = 'sess-any-cleanup-001';
let runtime: Runtime;
let tmpRoot: string;

beforeEach(() => {
  tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-any-cleanup-'));
  runtime = createRuntime({ dbPath: path.join(tmpRoot, 'overview.db') });
});

afterEach(async () => {
  await runtime.close();
  rmSync(tmpRoot, { recursive: true, force: true });
});

function insertRun(): number {
  return Number(
    runtime.db.run(
      `INSERT INTO judge_runs (session_id, verdict, score, coverage, executed, total, created_at)
       VALUES (?, 'fail', 0.5, 0.7, 5, 7, ?)`,
      [SESSION_ID, Date.now()],
    ).lastInsertRowid,
  );
}

function insertVerdict(runId: number, dataJson: string | null, status: string): void {
  runtime.db.run(
    `INSERT INTO judge_verdicts (run_id, session_id, layer, criterion, status, score, detail, data_json, created_at)
     VALUES (?, ?, 'L1', 'task.test_pass_rate', ?, 0.345, ?, ?, ?)`,
    [runId, SESSION_ID, status, `detail-${status}`, dataJson, Date.now()],
  );
}

describe('buildRsiOverview · 输出字段集合不变 + 脏 data_json 不崩', () => {
  it('响应体字段集合与键序逐字不变，畸形 data_json 不把看板打成 500', () => {
    runtime.db.run(
      `INSERT INTO sessions (id, title, provider, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
      [SESSION_ID, 'overview', 'custom', 'm', Date.now(), Date.now()],
    );
    const runId = insertRun();
    insertVerdict(runId, '{not-json', 'fail');
    insertVerdict(runId, 'null', 'fail');
    insertVerdict(runId, '42', 'fail');
    insertVerdict(runId, '[]', 'pass');
    insertVerdict(runId, '{}', 'pass');
    insertVerdict(runId, null, 'fail');

    const out = buildRsiOverview(runtime.db, SESSION_ID);
    if (!out.ok) throw new Error(`overview 失败：${out.error}`);
    const payload = out.payload;

    expect(Object.keys(payload)).toEqual(['session', 'judgeRuns', 'verdictsByRun', 'rsiRuns', 'attributions', 'eval', 'rules']);
    const evalSummary = payload.eval as Record<string, unknown>;
    expect(Object.keys(evalSummary)).toEqual([
      'runId',
      'status',
      'score',
      'detail',
      'measuredAt',
      'passed',
      'total',
      'denominator',
      'suites',
      'source',
      'evalSetFingerprint',
      'failureKinds',
      'samples',
      'reliability',
    ]);
    // 最新结构化行是 data_json='{}' 那条；其后更晚的旧行（NULL）不得抢走 chosen
    expect(evalSummary).toMatchObject({
      runId,
      status: 'pass',
      detail: 'detail-pass',
      source: 'structured',
      passed: null,
      total: null,
      denominator: null,
      suites: [],
      failureKinds: {},
      samples: 1,
      reliability: 'unmeasured',
    });
    const rows = (payload.verdictsByRun as Record<string, Array<Record<string, unknown>>>)[String(runId)];
    expect(rows).toHaveLength(6);
    for (const row of rows) {
      expect(Object.keys(row)).toEqual(['run_id', 'layer', 'criterion', 'status', 'score', 'detail', 'data']);
    }
    expect(rows.map((r) => r.data)).toEqual([null, null, 42, [], {}, null]);
  });
});

describe('ledger-migrate · parsed 收窄路径', () => {
  it('合法 JSON：缺 hash_version 的 anchor 补 1 并保留键序，已有数值版本不动', () => {
    const legacy = JSON.stringify({ type: 'anchor', seq: 3, anchor_hash: 'abc' });
    const v2 = JSON.stringify({ type: 'anchor', seq: 4, anchor_hash: 'def', hash_version: 2 });
    const report = stampMissingHashVersion(`${legacy}\n${v2}\n`);
    expect(report).toMatchObject({ anchors: 2, stamped: 1, alreadyVersioned: 1, invalid: 0, nonAnchor: 0 });
    const lines = report.content.split('\n');
    expect(lines[0]).toBe(JSON.stringify({ type: 'anchor', seq: 3, anchor_hash: 'abc', hash_version: 1 }));
    expect(lines[1]).toBe(v2);
  });

  it('非法 JSON 原样保留并计入 invalid，不猜测', () => {
    const anchor = JSON.stringify({ type: 'anchor', seq: 1 });
    const report = stampMissingHashVersion(`{not-json\n${anchor}\n`);
    expect(report).toMatchObject({ invalid: 1, anchors: 1, stamped: 1, nonAnchor: 0 });
    expect(report.content.split('\n')[0]).toBe('{not-json');
    expect(report.content.split('\n')[1]).toBe(JSON.stringify({ type: 'anchor', seq: 1, hash_version: 1 }));
  });

  it('非对象 JSON（null / 数字 / 字符串 / 布尔 / 数组）一律按非 anchor 原样保留', () => {
    const lines = ['null', '42', '"anchor"', 'true', '[1,2]', '{"type":"metric","seq":1}'];
    const report = stampMissingHashVersion(lines.join('\n'));
    expect(report).toMatchObject({ invalid: 0, anchors: 0, stamped: 0, alreadyVersioned: 0, nonAnchor: lines.length });
    expect(report.content).toBe(lines.join('\n'));
  });

  it('hash_version 不是 number（字符串）时补写为 1，与原 typeof 判定一致', () => {
    const line = JSON.stringify({ type: 'anchor', seq: 1, hash_version: '1' });
    const report = stampMissingHashVersion(line);
    expect(report).toMatchObject({ alreadyVersioned: 0, stamped: 1 });
    expect(JSON.parse(report.content)).toEqual({ type: 'anchor', seq: 1, hash_version: 1 });
  });
});

function makeRes() {
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.body = payload;
      return res;
    },
    setHeader() {
      return res;
    },
  };
  return res;
}

function controllerWithThrowingDb(thrown: unknown): RsiController {
  // 桩 db：只触发 buildRsiOverview 的第一次 db.get 抛错（不用 any 类型断言）
  const stub = {
    get() {
      throw thrown;
    },
  } as unknown as Db;
  return new RsiController(stub);
}

describe('RsiController.overview · catch 收窄', () => {
  const cases: Array<[string, unknown, string]> = [
    ['Error 取 message', new Error('boom'), 'boom'],
    ['Error 空 message 仍是空串', new Error(''), ''],
    ['带字符串 message 的普通对象', { message: 'from-object' }, 'from-object'],
    // 非 string message：旧实现会原样透出 5 / 对象 / 'fn'，收窄后回落固定文案（有意收严）
    ['非 string message（数字）回落固定文案', { message: 5 }, 'rsi overview failed'],
    ['字符串抛出物回落固定文案', 'just-a-string', 'rsi overview failed'],
    ['null 抛出物回落固定文案', null, 'rsi overview failed'],
  ];
  for (const [name, thrown, expected] of cases) {
    it(name, () => {
      const controller = controllerWithThrowingDb(thrown);
      const res = makeRes();
      controller.overview({ query: { session: SESSION_ID } } as unknown as Request, res as unknown as Response);
      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: { code: 'INTERNAL_ERROR', message: expected } });
    });
  }
});
