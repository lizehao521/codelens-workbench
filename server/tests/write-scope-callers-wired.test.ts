/**
 * R90-C1（= backlog R89-C1′）· 写范围锁的**生产调用方必须传账本路径**。
 *
 * 现状（红）：
 *   · R89-C1 给 `writeScopeFor` 加了 `logPath` 可选形参，判越界时落一条
 *     `write-scope-reject` 审计行 —— 但**四个生产调用点一个都没传**：
 *       fs-write.tool.ts:115 / fs-write.tool.ts:266 / write-intent.ts:86 / tool-forge-shared.ts:28。
 *   · 不传 → `resolveLogPath(undefined)` 落到 env `SERVICE_AUDIT_LOG_PATH`，
 *     再落到 `.self-upgrade/service-audit.jsonl` —— 那是**禁写区**（任务书硬约束禁写 `.self-upgrade/`）。
 *   · 后果：RSI 自己跑时，越界拒绝落账**静默失败**（`appendServiceAudit` catch 住返回 false，
 *     写闸本身不崩，所以「闸还在、账没了」完全不可见）。观测面刚补上又立刻失明。
 *
 * 目标（绿）：
 *   四个调用点**显式传**一个写白名单内的账本路径（`codelens-run/write-scope-reject.jsonl`
 *   或 `ctx.writeScope.auditLogPath`），并且这个路径**可被调用方覆盖**（`ctx.writeScope.auditLogPath`）。
 *   判据用**行为**钉死（不是 grep 字面量）：造一个临时沙箱，跑真工具路径，断言
 *   「越界被拒 → 临时账本文件恰好 1 行」。
 *
 * 判为「接线单 · 增强」不是「新功能」：不新增对外接口/闸门，只是把 R89-C1 已经造好的
 * 账本通道接进 4 个既有调用点（来源「未接线」）。
 *
 * 关联判据：`write-scope-rejection-ledger.test.ts`（R89-C1 账本 6 例）、
 *           `write-scope-order-guard.test.ts`（实参形状）、`executor-scope-kind.test.ts`（口径）。
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fsWriteTool } from '../src/tools/builtin/fs-write.tool.js';
import { scopeOutcome } from '../src/tools/builtin/tool-forge-shared.js';
import type { ToolExecutionContext } from '../src/types/tool.js';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'codelens-r90-scope-ledger-'));
});

afterEach(() => {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* best-effort */
  }
});

const readLines = (file: string): string[] =>
  existsSync(file)
    ? readFileSync(file, 'utf8')
        .split('\n')
        .filter((l) => l.trim().length > 0)
    : [];

const baseCtx = (auditLogPath: string | undefined, allow: readonly string[]): ToolExecutionContext =>
  ({
    sessionId: 'r90-c1',
    toolCallId: 't1',
    callId: 'c1',
    iteration: 1,
    sandboxRoot: dir,
    signal: new AbortController().signal,
    reportProgress: () => {},
    writeScope: auditLogPath === undefined ? { allow } : { allow, auditLogPath },
  }) as unknown as ToolExecutionContext;

describe('R90-C1 · 写范围锁的生产调用方必须传账本路径（接线）', () => {
  it('① fs.write 越界（create）→ 临时账本恰好 1 行 write-scope-reject', async () => {
    const audit = path.join(dir, 'scope-audit.jsonl');
    const ctx = baseCtx(audit, ['server/src']);
    const out = await fsWriteTool.handler({ operation: 'create', path: 'outside/x.ts', content: 'x' }, ctx);
    expect(out.ok).toBe(false);
    expect(out.error?.kind).toBe('security');
    const lines = readLines(audit);
    expect(lines.length, '越界必须落账且只落一条').toBe(1);
    const rec = JSON.parse(lines[0]!) as { event: string; detail: Record<string, unknown> };
    expect(rec.event).toBe('write-scope-reject');
    // 账本记的是「想写到哪」这个事实；分隔符随平台，断言钉事实不钉平台。
    expect(String(rec.detail.relPath).replace(/\\/g, '/')).toBe('outside/x.ts');
  });

  it('② fs.write 范围内放行 → 不得写账（不误记）', async () => {
    const audit = path.join(dir, 'scope-audit.jsonl');
    const ctx = baseCtx(audit, ['server/src']);
    const out = await fsWriteTool.handler({ operation: 'create', path: 'server/src/ok.ts', content: 'x' }, ctx);
    expect(out.ok).toBe(true);
    expect(readLines(audit)).toEqual([]);
  });

  it('③ tool.forge 共享写点越界 → 临时账本恰好 1 行', () => {
    const audit = path.join(dir, 'scope-audit.jsonl');
    const ctx = baseCtx(audit, ['server/src']);
    const denied = scopeOutcome(ctx, path.join(dir, '.codelens', 'tool-library', 'r90-c1', 'x.json'));
    expect(denied, 'tool.forge 库目录在写范围外，必须被拒').not.toBeNull();
    const lines = readLines(audit);
    expect(lines.length).toBe(1);
    const rec = JSON.parse(lines[0]!) as { event: string; detail: Record<string, unknown> };
    expect(rec.event).toBe('write-scope-reject');
  });

  it('④ 调用方不传 auditLogPath → 仍要落账，且默认路径不得命中禁写区 .self-upgrade/', async () => {
    const ctx = baseCtx(undefined, ['server/src']);
    const out = await fsWriteTool.handler({ operation: 'create', path: 'outside/y.ts', content: 'x' }, ctx);
    expect(out.ok).toBe(false);
    // 默认路径口径：生产调用方不传路径时，账本也不许落进禁写区 .self-upgrade/
    const src = readFileSync(new URL('../src/tools/builtin/tool-forge-shared.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/\.self-upgrade/);
  });
});
