/**
 * collectSnapshotEvidence 行为快照（NEW31 / R25-03 热点 1 前置判据）。
 *
 * 目的：在把复杂度 32 的 collectSnapshotEvidence 拆成若干纯函数之前，
 * 先把它的对外行为逐条钉死。拆分后本文件必须一字不改地继续通过。
 *
 * 覆盖：单 run 正常、多 run mixed、diff 缺失、二进制标记、空结果、db 不可用。
 */

import { describe, it, expect } from 'vitest';
import { collectSnapshotEvidence } from '../../src/services/rsi/generation-diff.snapshot.js';
import type { SnapshotCtx } from '../../src/services/rsi/generation-diff.snapshot.js';

interface Row {
  id: string;
  run_id: string | null;
  step: number | null;
  created_at: number;
  status: string;
  diff_json: string | null;
}

function fakeDb(rows: Row[]) {
  return { all: <T,>() => rows as unknown as T[] };
}

function ctx(over: Partial<SnapshotCtx> = {}): SnapshotCtx {
  return {
    sessionId: 's1',
    t0: 0,
    t1: 1000,
    expectedPaths: ['a.ts'],
    writeCalls: [{ path: 'a.ts', op: 'write' }],
    blindSpots: [],
    invalidArgsCount: 0,
    ...over,
  };
}

function diffJson(path: string, added: number, removed: number, body = '+x\n-y'): string {
  return JSON.stringify([{ path, operation: 'write', added, removed, diff: body }]);
}

function row(over: Partial<Row> = {}): Row {
  return {
    id: 'cp1',
    run_id: 'r1',
    step: 1,
    created_at: 100,
    status: 'active',
    diff_json: diffJson('a.ts', 1, 1),
    ...over,
  };
}

describe('collectSnapshotEvidence 行为快照', () => {
  it('单 run 单文件：complete，事件与行数正确', () => {
    const ev = collectSnapshotEvidence(fakeDb([row()]), ctx());
    expect(ev).not.toBeNull();
    expect(ev!.status).toBe('complete');
    expect(ev!.source).toBe('checkpoint');
    expect(ev!.events).toHaveLength(1);
    expect(ev!.events[0]).toMatchObject({
      callId: 'cp:cp1',
      path: 'a.ts',
      op: 'write',
      plus: 1,
      minus: 1,
      reconstructable: true,
    });
    expect(ev!.changedLines).toBe(2);
    expect(ev!.blindSpots).toEqual([]);
    expect(ev!.coveredWrites).toBe(1);
    expect(ev!.textTruncated).toBe(false);
    expect(ev!.aggregateText).toContain('RSI-GEN path="a.ts"');
  });

  it('多 run：整代降 partial 并记 mixed_runs', () => {
    const rows = [
      row({ id: 'cp1', run_id: 'r1', created_at: 100 }),
      row({ id: 'cp2', run_id: 'r2', created_at: 200 }),
    ];
    const ev = collectSnapshotEvidence(fakeDb(rows), ctx());
    expect(ev!.status).toBe('partial');
    expect(ev!.blindSpots).toContain('mixed_runs');
    // 择一：created_at 更大的 r2 胜出
    expect(ev!.events[0].callId).toBe('cp:cp2');
  });

  it('diff_json 缺失且非 pruned：记 missing_diff，整代降 partial', () => {
    const rows = [
      row({ id: 'cp1', diff_json: diffJson('a.ts', 1, 1) }),
      row({ id: 'cp2', step: 2, diff_json: null }),
    ];
    const ev = collectSnapshotEvidence(fakeDb(rows), ctx());
    expect(ev!.status).toBe('partial');
    expect(ev!.blindSpots).toContain('missing_diff');
  });

  it('唯一一行缺 diff：chosen 为空，返回 null', () => {
    expect(collectSnapshotEvidence(fakeDb([row({ diff_json: null })]), ctx())).toBeNull();
  });

  it('pruned 快照缺 diff 不算 missing', () => {
    const ev = collectSnapshotEvidence(
      fakeDb([row({ diff_json: null, status: 'pruned' })]),
      ctx(),
    );
    // 唯一一行被跳过 → chosen 为空 → 返回 null
    expect(ev).toBeNull();
  });

  it('二进制标记：记 binary_or_large，changedLines 为 null', () => {
    const ev = collectSnapshotEvidence(
      fakeDb([row({ diff_json: diffJson('a.ts', 5, 5, '[二进制或大文件 已省略]') })]),
      ctx(),
    );
    expect(ev!.blindSpots).toContain('binary_or_large');
    expect(ev!.changedLines).toBeNull();
  });

  it('无快照行：返回 null', () => {
    expect(collectSnapshotEvidence(fakeDb([]), ctx())).toBeNull();
  });

  it('db 不可用：返回 null 而不是抛错', () => {
    expect(collectSnapshotEvidence({} as never, ctx())).toBeNull();
  });

  it('expectedPaths 未全覆盖：不得 complete', () => {
    const ev = collectSnapshotEvidence(
      fakeDb([row()]),
      ctx({ expectedPaths: ['a.ts', 'b.ts'] }),
    );
    expect(ev!.status).toBe('partial');
  });

  it('invalidArgsCount > 0：不得 complete', () => {
    const ev = collectSnapshotEvidence(fakeDb([row()]), ctx({ invalidArgsCount: 1 }));
    expect(ev!.status).toBe('partial');
  });

  it('metadataOnly：rename/delete/purge 出现在 writeCalls 时为 true', () => {
    const ev = collectSnapshotEvidence(
      fakeDb([row()]),
      ctx({ writeCalls: [{ path: 'a.ts', op: 'delete' }] }),
    );
    expect(ev!.metadataOnly).toBe(true);
  });
});
