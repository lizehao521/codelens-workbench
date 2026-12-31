/**
 * 判据 · RsiReflectionController.getReflection（R136-C1 · 补判据：此前 0 判据）。
 *
 * 靶区：server/src/controllers/rsi-reflection.controller.ts
 * 诊断（轮 136，自己 RSI 进化自己）：`GET /api/v1/rsi/reflection` 实例实测恒为
 * `{"reflections":[],"total":0}`。根因：controller 只认 ledger.jsonl 中 `type:'reflection'`
 * 条目，而该 type 在 ledger 全历史（607 行）0 条、`server/src` 无任何写入者；
 * 真实反思数据在 `.self-upgrade/gaps.jsonl`（15 条 / 12 open），`server/src` 零引用。
 * 即「端点注册了、路由挂了、数据源选错」的死端点——RSI 发现的问题喂不回派单。
 *
 * 本文件钉住（接线后口径）：
 *  1. gaps.jsonl 里 status=open 的条目 → 一条一条映射成 reflection，倒序（最新在前）；
 *  2. priority 取 severity；gaps[] 带 area/severity/status/finding/nextAction；evidence[] 原文；
 *  3. 非 open（resolved/verified）默认不返回；`?status=` 显式指定才返回；
 *  4. ledger.jsonl 的 `type:'reflection'` 条目仍被识别（旧读法不删，兼容潜在写入方）；
 *  5. limit 生效；文件缺席 → `{"reflections":[],"total":0}`；坏行跳过不 500。
 *
 * attribution=human（tests/ 属人目录；本轮 CodeLens 实例按判据先行补红判据，不改任何既有断言）
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/rsi-reflection-controller.test.ts
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Request, Response } from 'express';
import { RsiReflectionController } from '../src/controllers/rsi-reflection.controller.js';

let work: string;
let gapsPath: string;
let ledgerPath: string;

const GAP_OPEN_HIGH = {
  at: '2026-12-20T14:28:40.048Z', reconstructed: true, attribution: 'agent',
  area: 'baseline', severity: 'high', status: 'open',
  finding: '基线漂移超阈值：628 个受保护文件中 10 个偏差', evidence: 'baseline_drift_check 实跑输出',
  nextAction: '由人确认后重锚',
};
const GAP_OPEN_INFO = {
  at: '2026-12-21T08:00:00.000Z', reconstructed: false, attribution: 'human',
  area: 'observability', severity: 'info', status: 'open',
  finding: '第二条 open', evidence: 'e2', nextAction: 'a2',
};
const GAP_RESOLVED = {
  at: '2026-12-20T15:00:00.000Z', reconstructed: false, attribution: 'human',
  area: 'judge', severity: 'medium', status: 'resolved',
  finding: '已解决的不该默认出现', evidence: 'e3', nextAction: 'a3',
};

function reqOf(query: Record<string, unknown> = {}): Request {
  return { query } as unknown as Request;
}
function resOf(): { res: Response; take: () => { status: number; body: any } } {
  let status = 200;
  let body: any;
  const res = {
    json: (b: unknown) => { body = b; return res; },
    status: (code: number) => { status = code; return res; },
  } as unknown as Response;
  return { res, take: () => ({ status, body }) };
}

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'rsi-reflection-'));
  gapsPath = join(work, 'gaps.jsonl');
  ledgerPath = join(work, 'ledger.jsonl');
});
afterEach(() => {
  rmSync(work, { recursive: true, force: true });
});

describe('RsiReflectionController.getReflection · R136-C1 接线 gaps.jsonl', () => {
  it('open gap → 一条 reflection（倒序、priority=severity、gaps/evidence 映射）', () => {
    writeFileSync(gapsPath, [GAP_OPEN_HIGH, GAP_OPEN_INFO, GAP_RESOLVED].map((g) => JSON.stringify(g)).join('\n') + '\n');
    const ctl = new RsiReflectionController({} as never, { gapsPath, ledgerPath });
    const { res, take } = resOf();
    // 契约：limit 缺省 = 1（原口径不改）；要几条必须显式要。
    ctl.getReflection(reqOf({ limit: '10' }), res);
    const { status, body } = take();
    expect(status).toBe(200);
    expect(body.total).toBe(2);
    expect(body.reflections.map((r: any) => r.at)).toEqual([GAP_OPEN_INFO.at, GAP_OPEN_HIGH.at]);
    const first = body.reflections[1];
    expect(first.priority).toBe('high');
    expect(first.gaps).toEqual([{
      area: 'baseline', severity: 'high', status: 'open',
      finding: GAP_OPEN_HIGH.finding, nextAction: GAP_OPEN_HIGH.nextAction,
    }]);
    expect(first.evidence).toEqual([GAP_OPEN_HIGH.evidence]);
    expect(first.raw.status).toBe('open');
  });

  it('?status=resolved 才返回非 open 条目', () => {
    writeFileSync(gapsPath, [GAP_OPEN_HIGH, GAP_RESOLVED].map((g) => JSON.stringify(g)).join('\n') + '\n');
    const ctl = new RsiReflectionController({} as never, { gapsPath, ledgerPath });
    const { res, take } = resOf();
    ctl.getReflection(reqOf({ status: 'resolved' }), res);
    const { body } = take();
    expect(body.total).toBe(1);
    expect(body.reflections[0].raw.area).toBe('judge');
  });

  it('ledger.jsonl 的 type:reflection 条目仍被识别并与 gaps 合并后统一倒序', () => {
    writeFileSync(gapsPath, JSON.stringify(GAP_OPEN_HIGH) + '\n');
    writeFileSync(ledgerPath, [
      JSON.stringify({ at: '2026-12-19T00:00:00.000Z', verdict: 'verified', task: 'x' }),
      JSON.stringify({ type: 'reflection', at: '2026-12-22T00:00:00.000Z', gaps: [], priority: 'medium', evidence: ['L1'] }),
    ].join('\n') + '\n');
    const ctl = new RsiReflectionController({} as never, { gapsPath, ledgerPath });
    const { res, take } = resOf();
    ctl.getReflection(reqOf({ limit: '10' }), res);
    const { body } = take();
    expect(body.total).toBe(2);
    expect(body.reflections[0].at).toBe('2026-12-22T00:00:00.000Z');
    expect(body.reflections[0].evidence).toEqual(['L1']);
    expect(body.reflections[1].at).toBe(GAP_OPEN_HIGH.at);
  });

  it('limit=1 只回最新一条', () => {
    writeFileSync(gapsPath, [GAP_OPEN_HIGH, GAP_OPEN_INFO].map((g) => JSON.stringify(g)).join('\n') + '\n');
    const ctl = new RsiReflectionController({} as never, { gapsPath, ledgerPath });
    const { res, take } = resOf();
    ctl.getReflection(reqOf({ limit: '1' }), res);
    expect(take().body.total).toBe(1);
    expect(take().body.reflections[0].at).toBe(GAP_OPEN_INFO.at);
  });

  it('limit 缺省 = 1（原契约锚点，接线不得改）', () => {
    writeFileSync(gapsPath, [GAP_OPEN_HIGH, GAP_OPEN_INFO].map((g) => JSON.stringify(g)).join('\n') + '\n');
    const ctl = new RsiReflectionController({} as never, { gapsPath, ledgerPath });
    const { res, take } = resOf();
    ctl.getReflection(reqOf(), res);
    const { body } = take();
    expect(body.total).toBe(1);
    expect(body.reflections[0].at).toBe(GAP_OPEN_INFO.at);
  });

  it('两份文件都缺席 → {reflections:[],total:0}，不 500', () => {
    const ctl = new RsiReflectionController({} as never, { gapsPath, ledgerPath });
    const { res, take } = resOf();
    ctl.getReflection(reqOf(), res);
    const { status, body } = take();
    expect(status).toBe(200);
    expect(body).toEqual({ reflections: [], total: 0 });
  });

  it('gaps.jsonl 含坏行 / 无 status 行 → 坏行跳过，无 status 视为非 open 默认不出', () => {
    writeFileSync(gapsPath, [
      '{not json',
      JSON.stringify({ ...GAP_OPEN_HIGH, status: undefined }),
      JSON.stringify(GAP_OPEN_INFO),
    ].join('\n') + '\n');
    const ctl = new RsiReflectionController({} as never, { gapsPath, ledgerPath });
    const { res, take } = resOf();
    ctl.getReflection(reqOf(), res);
    const { status, body } = take();
    expect(status).toBe(200);
    expect(body.total).toBe(1);
    expect(body.reflections[0].at).toBe(GAP_OPEN_INFO.at);
  });
});
