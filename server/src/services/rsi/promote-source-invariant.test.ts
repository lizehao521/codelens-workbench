/**
 * 轮 116 · R116-C1 判据：`writeToBacklog` 并入缺陷后**不得**凭条目里的
 * 既有事实（而非本次并入的缺陷）把 candidate 转正 —— 状态是「条目与事实一致」，
 * 不是「只要里面有一条 actionable 就转正」。
 *
 * ── 诊断（轮 116 双循环互审 · 空转清单 A1；探针 `_r116_probe.mjs` 的 C/D 段实测）──
 * 症状：R115-C1 的修法用 `existing.defects.some(d => d.agentActionable)` 判定转正，
 *   但 `.some` 扫的是**条目里已有的全部缺陷**，不是**本次并入的那一条**。
 *   于是：新建条目（status=candidate，内含 agentActionable=true 的缺陷，这是
 *   `writeToBacklog` 的既有契约——新建条目永不转正，由 `promoteAgentActionable`
 *   负责）之后再并入一条 **agentActionable=false** 的缺陷 → `.some` 仍为 true
 *   → 条目被**无条件转正**。
 *   实测（`_r116_probe.mjs` C 段）：
 *     statusAfterNew = 'candidate'（含 actionable 缺陷）
 *     statusAfterMergeNonActionable = 'agent_actionable'  ← 并入的是非 actionable 缺陷
 *     promotedBySeparateCall = 0（条目已不是 candidate，promoteAgentActionable 看不见它）
 *   → **状态谎报**：账本说「可喂给 Agent」，而条目里 actionable 的事实来自新建条目
 *     （既有契约明确由 promoteAgentActionable 负责转正，见 defect-registrar.test.ts
 *     与 finish-promote-wiring.test.ts 的断言）。
 *   → 账本是内循环唯一燃料；状态谎报 = 派单拿不到可做的事 / 或做错的事。
 *
 * 判据（可测、可红）：
 *   ① **并入非 actionable 缺陷不得转正**：新建条目（含 actionable 缺陷，status=candidate）
 *      之后并入一条 agentActionable=false 的缺陷 → 状态**仍是 candidate**。
 *   ② **并入 actionable 缺陷必须转正**（R115-C1 不变式不得回归）：并入
 *      agentActionable=true 的缺陷 → 状态 `agent_actionable`。
 *   ③ **转正的事实来自本次并入**（契约锁死）：上两条合起来即
 *      「status === 'agent_actionable' ⟺ 本次并入的缺陷里有 actionable 的」，
 *      即转正判据只看本次并入的缺陷，不看条目里已有的。
 *   ④ **对照组（非恒真）**：只含非 actionable 缺陷的条目，并入同类缺陷后仍是 candidate。
 *
 * 边界（本单**不**碰）：新建条目永不转正（`promoteAgentActionable` 负责，既有契约）；
 *   已 `agent_actionable` 的条目并入非 actionable 缺陷不得降级（R115-C1 判据 ④ 已钉）。
 *
 * 运行方式：cd server && node node_modules/vitest/vitest.mjs run \
 *             src/services/rsi/promote-source-invariant.test.ts
 * 预期结果：全绿；旧代码形态下 ① 红（见 `scripts/_r116_redprobe.mjs`）。
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promoteAgentActionable, writeToBacklog, type DefectRecord, type BacklogEntry } from './defect-registrar.js';

let dir = '';
let backlogPath = '';

/** 构造一条缺陷记录（dedupKey 可指定）。 */
function defect(over: Partial<DefectRecord> & { dedupKey: string }): DefectRecord {
  return {
    id: `d-${Math.random().toString(36).slice(2, 8)}`,
    source: 'rejected_tool',
    severity: 'low',
    symptom: 's',
    location: 'loc',
    evidence: 'ev',
    agentActionable: false,
    at: 1,
    ...over,
  } as DefectRecord;
}

const readEntries = (): BacklogEntry[] =>
  (JSON.parse(readFileSync(backlogPath, 'utf8')) as { entries: BacklogEntry[] }).entries;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'codelens-promote-src-'));
  backlogPath = path.join(dir, 'backlog.json');
  writeFileSync(backlogPath, `${JSON.stringify({ entries: [] }, null, 2)}\n`, 'utf8');
});

afterEach(() => {
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
});

describe('R116-C1 · 转正判据只看「本次并入」的缺陷，不看条目里已有的事实', () => {
  it('① 新建条目（含 actionable 缺陷，status=candidate）之后并入**非 actionable** 缺陷 → 仍是 candidate', () => {
    // 新建条目：writeToBacklog 的既有契约 = 新建永不转正（由 promoteAgentActionable 负责）
    writeToBacklog(
      [defect({ dedupKey: 'k1', agentActionable: true, source: 'error', severity: 'high' })],
      backlogPath,
    );
    expect(readEntries()[0]!.status, '新建条目按既有契约仍是 candidate').toBe('candidate');
    expect(readEntries()[0]!.defects.some((d) => d.agentActionable)).toBe(true);

    // 并入一条 **agentActionable=false** 的缺陷（同 dedupKey 命中既有条目）
    writeToBacklog([defect({ dedupKey: 'k1', agentActionable: false })], backlogPath);

    const entry = readEntries()[0]!;
    expect(entry.defects).toHaveLength(2);
    expect(
      entry.status,
      '本次并入的缺陷不是 actionable，条目却已被转正 —— 状态谎报（事实来自新建条目，不是本次并入）',
    ).toBe('candidate');
  });

  it('② R115-C1 不变式不得回归：并入 actionable 缺陷 → 必须转正', () => {
    writeToBacklog([defect({ dedupKey: 'k2' })], backlogPath);
    expect(readEntries()[0]!.status).toBe('candidate');

    writeToBacklog(
      [defect({ dedupKey: 'k2', agentActionable: true, source: 'error', severity: 'high' })],
      backlogPath,
    );
    expect(readEntries()[0]!.status).toBe('agent_actionable');
  });

  it('③ 契约锁死：转正 ⟺ 本次并入的缺陷里有 actionable（不看条目已有）', () => {
    // 场景 A：已有 actionable 事实 + 本次并入非 actionable → 不转正
    writeToBacklog([defect({ dedupKey: 'k3', agentActionable: true, source: 'error' })], backlogPath);
    writeToBacklog([defect({ dedupKey: 'k3', agentActionable: false })], backlogPath);
    const a = readEntries().find((e) => e.defects.some((d) => d.dedupKey === 'k3'))!;
    expect(a.status, '场景 A：本次并入非 actionable → 不转正').toBe('candidate');

    // 场景 B：已有非 actionable 事实 + 本次并入 actionable → 转正
    writeToBacklog([defect({ dedupKey: 'k4' })], backlogPath);
    writeToBacklog(
      [defect({ dedupKey: 'k4', agentActionable: true, source: 'error', severity: 'high' })],
      backlogPath,
    );
    const b = readEntries().find((e) => e.defects.some((d) => d.dedupKey === 'k4'))!;
    expect(b.status, '场景 B：本次并入 actionable → 转正').toBe('agent_actionable');

    // 场景 C：promoteAgentActionable 仍然管得着 candidate（既有契约）
    expect(promoteAgentActionable(backlogPath), '场景 A 的 candidate 仍可被 promote 转正').toBe(1);
    const c = readEntries().find((e) => e.defects.some((d) => d.dedupKey === 'k3'))!;
    expect(c.status).toBe('agent_actionable');
  });

  it('④ 对照组：只含非 actionable 缺陷的条目，并入同类缺陷后仍是 candidate', () => {
    writeToBacklog([defect({ dedupKey: 'k5' })], backlogPath);
    writeToBacklog([defect({ dedupKey: 'k5' })], backlogPath);
    expect(readEntries()[0]!.status).toBe('candidate');
    expect(readEntries()[0]!.defects).toHaveLength(2);
  });
});
