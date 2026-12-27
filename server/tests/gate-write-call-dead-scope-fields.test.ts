/**
 * R88-C1 判据 —— gateWriteCall 的写范围锁字段是「已实现、零传参」的死字段，必须删除。
 *
 * 背景（轮 88 诊断 · R83-C1 闭合）：
 *   `gateWriteCall` 在轮 40 之后新增了两个字段 `relPath` / `allowedPrefixes`，
 *   内部调 `writeScopeFor` 做写范围锁。但**全仓生产代码中没有一个调用方传这两个字段**：
 *     · 唯一生产调用方 `fs-write.tool.ts:101` 只传 occupancy / finishReason / admissionItems 三组；
 *     · `relPath` / `allowedPrefixes` 只出现在 `gate-write-call-scope-integration.test.ts`（测试自产自销）。
 *   而写范围锁早已在 3 处生产代码真正生效：
 *     · `fs-write.tool.ts:114`（jail 之后，create/overwrite/append/replace/delete/purge）
 *     · `fs-write.tool.ts:265`（rename 的 newPath 目标）
 *     · `write-intent.ts:86`（执行器级前置准入，调用 handler 之前）
 *     · `tool-forge-shared.ts:28`（tool.forge 五处写点）
 *   所以 `gateWriteCall` 里的那段是**第 4 处重复实现且零传参** —— 死字段。
 *
 * 判据（精炼类，零行为变化）：
 *   ① `GateWriteCallInput` 不再含 `relPath` / `allowedPrefixes` 字段（静态锁）；
 *   ② `gateWriteCall` 源码中不再出现 `writeScopeFor`（不再重复判范围）；
 *   ③ `fs-write.tool.ts` 生产调用方仍不传这两个字段（不得反向接线）；
 *   ④ 零行为变化：`writeScopeFor` 仍在工具层生效（`fs-write.tool.ts` 仍调用它）；
 *   ⑤ 拒绝形态不变：工具层越界仍返回 `WRITE_GATE_CLOSED` + `kind: 'security'`。
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gateRejectionOutcome, gateWriteCall, writeScopeFor } from '../src/services/agent/write-guard.js';

function readSrc(rel: string): string {
  return readFileSync(new URL(rel, import.meta.url), 'utf8');
}

describe('R88-C1 · gateWriteCall 的死字段（relPath/allowedPrefixes）已删除', () => {
  it('① GateWriteCallInput 不再声明 relPath / allowedPrefixes 字段', () => {
    const src = readSrc('../src/services/agent/write-guard.ts');
    // 取接口体（从 export interface GateWriteCallInput 到匹配的 `}`）
    const start = src.indexOf('export interface GateWriteCallInput');
    expect(start).toBeGreaterThan(-1);
    const body = src.slice(start, src.indexOf('}', start) + 1);
    expect(body).not.toContain('relPath');
    expect(body).not.toContain('allowedPrefixes');
    // 输入接口仍在（不得把整个接口删掉，只删死字段）
    expect(body).toContain('planItemId');
    expect(body).toContain('occupancy');
  });

  it('② gateWriteCall 源码不再调 writeScopeFor（不再重复判范围）', () => {
    const src = readSrc('../src/services/agent/write-guard.ts');
    // 取 gateWriteCall 函数体（从 export function gateWriteCall 到下一个 /** 或 EOF）
    const start = src.indexOf('export function gateWriteCall');
    expect(start).toBeGreaterThan(-1);
    const body = src.slice(start);
    expect(body).not.toContain('writeScopeFor(');
    expect(body).not.toContain('scopeVerdict');
  });

  it('③ 生产调用方 fs-write.tool.ts 仍不传 relPath / allowedPrefixes（不得反向接线）', () => {
    const src = readSrc('../src/tools/builtin/fs-write.tool.ts');
    expect(src).not.toContain('relPath:');
    expect(src).not.toContain('allowedPrefixes');
  });

  it('④ 零行为变化：writeScopeFor 仍在工具层生效（fs-write.tool.ts 仍调用它）', () => {
    const src = readSrc('../src/tools/builtin/fs-write.tool.ts');
    expect(src).toContain('writeScopeFor(');
  });

  it('⑤ 拒绝形态不变：工具层越界仍 WRITE_GATE_CLOSED + kind security', () => {
    const v = writeScopeFor('docs/leak.md', ['server/src']);
    expect(v.allowed).toBe(false);
    const out = gateRejectionOutcome(v.reason, 'scope_violation');
    expect(out.error.code).toBe('WRITE_GATE_CLOSED');
    expect(out.error.kind).toBe('security');
    expect(out.error.retryable).toBe(false);
  });

  it('⑥ 零行为变化：删字段后 gateWriteCall 仍按 occupancy/finishReason 判定（承接被删测试的向后兼容断言）', () => {
    // 这三条原本在已删的 gate-write-call-scope-integration.test.ts「向后兼容」组里，
    // 随死字段测试一并移到这里，保证覆盖率不降。
    expect(gateWriteCall({ toolName: 'fs_write', operation: 'overwrite' }).allowed).toBe(true);
    const high = gateWriteCall({ toolName: 'fs_write', operation: 'overwrite', occupancy: 0.95 });
    expect(high.allowed).toBe(false);
    expect(high.reason).toContain('上下文占用');
    const fin = gateWriteCall({ toolName: 'fs_write', operation: 'overwrite', finishReason: 'context_full' });
    expect(fin.allowed).toBe(false);
    expect(fin.reason).toContain('任务已进入收尾原因');
  });
});
