/**
 * 轮 115 · R115-C1 判据：`writeToBacklog` 并入 actionable 缺陷后，
 * 条目状态必须与事实一致（不变式，不是「一次性快照」）
 *
 * ── 诊断（轮 115 双循环互审 · 空转清单 A1；探针 `_r115_probe13.mjs` 实测）──
 * 症状：`writeToBacklog` 的 dedup 命中路径（同 dedupKey 并入既有条目）**不改 status**。
 *   于是存在状态与事实不一致的形态：
 *     ① 条目因**只有非 actionable 缺陷**（rejected_tool / degraded_slot）建成 candidate；
 *     ② 之后同一 dedupKey 命中的新缺陷是 **agentActionable=true**（source=error）；
 *     ③ writeToBacklog 把它并入**同一个 candidate 条目** → 条目里已有 actionable 缺陷，
 *        但 status 仍是 candidate。
 *   实测读数（`_r115_probe13.mjs`）：`status='candidate'` 且 `defects` 里
 *   `agentActionable=[false,true]` → **状态与事实不一致**。
 *
 *   根因：状态是**一次性快照**（只有 `promoteAgentActionable` 在收尾那一刻算一次），
 *   不是 `writeToBacklog` 的**不变式**。任何不经过收尾登记段的写入路径
 *   （脚本 / 修复工具 / 其它调用方）都会留下不一致条目。
 *
 *   生产账本实测（`_r115_probe5.mjs` / `_r115_probe10.mjs`）：343 条 = candidate 17
 *   + agent_actionable 326；**17 条 candidate 里 actionable=true 的缺陷数 = 0**
 *   —— 说明当前这批 candidate 恰好都是「转不了的」，但**这条不一致路径是活的**
 *   （一旦有 actionable 缺陷并入 candidate 条目，账本就停在候选态）。
 *
 * 判据（可测、可红；每条都可被破坏夹具打红）：
 *   ① **并入即一致**：把 actionable 缺陷并入既有 candidate 条目后，
 *      条目状态必须是 `agent_actionable`（不是 candidate）。
 *   ② **不变式**：任意一次**并入**之后，账本里不存在
 *      「status==='candidate' 且含 agentActionable=true 缺陷」的条目。
 *   ③ **对照组（非恒真）**：只含 agentActionable=false 缺陷的条目，
 *      `writeToBacklog` 之后**仍是 candidate** —— 判据 ① 不是「把所有 candidate 都转正」。
 *   ④ **不误伤已转正条目**：已 `agent_actionable` 的条目再并入非 actionable 缺陷，
 *      状态不得被降回 candidate。
 *
 * 边界（本单**不**碰）：**新建**条目仍是 candidate（由 `promoteAgentActionable` 负责转正，
 *   见 `defect-registrar.test.ts` 与 `finish-promote-wiring.test.ts` 的既有断言）。
 *   本单只修「并入后状态与事实不一致」这一条路径。
 *
 * 运行方式：cd server && node node_modules/vitest/vitest.mjs run \
 *             src/services/rsi/promote-invariant.test.ts
 * 预期结果：全绿；旧代码形态下 ① 红（见 `scripts/_r115_redprobe.mjs`）。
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
  dir = mkdtempSync(path.join(tmpdir(), 'codelens-promote-inv-'));
  backlogPath = path.join(dir, 'backlog.json');
  writeFileSync(backlogPath, `${JSON.stringify({ entries: [] }, null, 2)}\n`, 'utf8');
});

afterEach(() => {
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
});

describe('R115-C1 · writeToBacklog 必须让「状态」与「条目里的事实」保持一致', () => {
  it('① 并入 actionable 缺陷：条目必须同时被转正（不得停在 candidate）', () => {
    // ① 一条只有非 actionable 缺陷的条目 → candidate
    writeToBacklog([defect({ dedupKey: 'k1' })], backlogPath);
    expect(readEntries()[0]!.status).toBe('candidate');

    // ② 同 dedupKey 的 **agentActionable=true** 缺陷并入既有条目
    writeToBacklog(
      [defect({ dedupKey: 'k1', agentActionable: true, source: 'error', severity: 'high' })],
      backlogPath,
    );

    const entry = readEntries()[0]!;
    expect(entry.defects.some((d) => d.agentActionable), '并入后条目里应已有 actionable 缺陷').toBe(true);
    expect(
      entry.status,
      '条目已含 agentActionable=true 的缺陷，状态却仍是 candidate —— 状态与事实不一致',
    ).toBe('agent_actionable');
  });

  it('② 不变式：并入之后，不存在「含 actionable 缺陷且 status=candidate」的**并入条目**', () => {
    // 只有「并入」路径才由本单负责（新建条目转正由 promoteAgentActionable 负责，
    // 见 defect-registrar.test.ts 的既有断言；本单不碰那条契约）。
    writeToBacklog([defect({ dedupKey: 'b' })], backlogPath);
    writeToBacklog([defect({ dedupKey: 'c' })], backlogPath);
    writeToBacklog([defect({ dedupKey: 'c', agentActionable: true, source: 'error' })], backlogPath);

    const inconsistent = readEntries().filter(
      (e) => e.status === 'candidate' && e.defects.some((d) => d.agentActionable),
    );
    expect(inconsistent.map((e) => e.id), '状态与事实不一致：含 actionable 缺陷却仍是 candidate').toEqual([]);
  });

  it('③ 对照组：只含 agentActionable=false 缺陷的条目，写完之后仍是 candidate', () => {
    writeToBacklog([defect({ dedupKey: 'x' })], backlogPath);
    expect(readEntries()[0]!.status).toBe('candidate');
  });

  it('④ 不误伤：已 agent_actionable 的条目再并入非 actionable 缺陷，状态不得被降回 candidate', () => {
    writeToBacklog([defect({ dedupKey: 'm', agentActionable: true, source: 'error' })], backlogPath);
    // 新建条目由 promoteAgentActionable 转正（本单不改这条既有契约）。
    promoteAgentActionable(backlogPath);
    const target = readEntries().find((e) => e.defects.some((d) => d.dedupKey === 'm'))!;
    expect(target.status).toBe('agent_actionable');

    writeToBacklog([defect({ dedupKey: 'm', agentActionable: false })], backlogPath);
    const after = readEntries().find((e) => e.defects.some((d) => d.dedupKey === 'm'))!;
    expect(after.status, '已转正条目不得被降回 candidate').toBe('agent_actionable');
  });
});
