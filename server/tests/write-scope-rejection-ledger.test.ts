/**
 * R89-C1（= backlog R82-C3）· 写范围越界拒绝必须有账本出口。
 *
 * 现状（红）：
 *   · 写范围越界被 `writeScopeFor` 判越界后，只回一个 `gateRejectionOutcome`
 *     （`error.kind = 'security'`），**没有任何越界明细落账**；
 *   · `write-guard.ts` 顶部声明「纯函数、无 IO」，全仓不 import 账本库、不含 `appendFile`；
 *   · 于是「越界拒绝发生了多少次 / 试图写到哪个路径 / 允许前缀是什么」在观测面上**查不到**，
 *     与其它 `security` 拒绝混在一列 `tool_calls.error_kind` 里无法区分。
 *
 * 目标（绿）：
 *   越界拒绝落**写白名单内已有**的审计通道 `appendServiceAudit`
 *   （`server/src/services/rsi/service-audit-log.ts`，7 个生产调用点已接线，
 *   默认路径 `.self-upgrade/service-audit.jsonl`，可被 `SERVICE_AUDIT_LOG_PATH` 覆盖），
 *   事件名 `write-scope-reject`，payload 必须带得出「越界事实」：
 *     relPath / allowedPrefixes / reason / 触发点。
 *
 * 为什么走 service-audit 而不是 `.self-upgrade/rejections.jsonl`：
 *   · `rejections.jsonl` 的 `Rejection.stage` 是**出题阶段**枚举
 *     （propose / author-compile / author-baseline / adopt-a2 / adopt-a4），
 *     塞进运行期写闸拒绝会让 `readRejections` 的消费者读到异种行；
 *   · service-audit 的 `event` 是开放 string，且已有 7 个生产调用点，是既有惯例。
 *
 * 关联判据：`executor-scope-kind.test.ts`（口径）、`write-intent.test.ts`（登记表）。
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeScopeFor } from '../src/services/agent/write-guard.js';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'codelens-scope-ledger-'));
});

afterEach(() => {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* best-effort */
  }
});

const readLines = (file: string): string[] =>
  readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim().length > 0);

describe('R89-C1 · 写范围越界拒绝必须落账（账本通道）', () => {
  it('① 越界拒绝必须写出事件名 write-scope-reject 的审计行', () => {
    const file = path.join(dir, 'audit.jsonl');
    const v = writeScopeFor('server/tests/x.ts', ['server/src'], file);
    expect(v.allowed).toBe(false);
    const lines = readLines(file);
    expect(lines.length).toBe(1);
    const rec = JSON.parse(lines[0]!) as { event: string; detail: Record<string, unknown> };
    expect(rec.event).toBe('write-scope-reject');
  });

  it('② payload 必须带得出越界事实：relPath / allowedPrefixes / reason', () => {
    const file = path.join(dir, 'audit.jsonl');
    writeScopeFor('server/tests/x.ts', ['server/src'], file);
    const rec = JSON.parse(readLines(file)[0]!) as { detail: Record<string, unknown> };
    expect(rec.detail.relPath).toBe('server/tests/x.ts');
    expect(rec.detail.allowedPrefixes).toEqual(['server/src']);
    expect(String(rec.detail.reason)).toContain('NOT_RUN');
  });

  it('③ 放行（范围内）不得写账——不许把正常写入也记账', () => {
    const file = path.join(dir, 'audit.jsonl');
    const v = writeScopeFor('server/src/a.ts', ['server/src'], file);
    expect(v.allowed).toBe(true);
    let raw = '';
    try {
      raw = readFileSync(file, 'utf8');
    } catch {
      raw = '';
    }
    expect(raw).toBe('');
  });

  it('④ 上跳段（..）越界同样落账', () => {
    const file = path.join(dir, 'audit.jsonl');
    const v = writeScopeFor('../../etc/passwd', ['server/src'], file);
    expect(v.allowed).toBe(false);
    const rec = JSON.parse(readLines(file)[0]!) as { detail: Record<string, unknown> };
    expect(rec.detail.relPath).toBe('../../etc/passwd');
  });

  it('⑤ 未声明写范围（自由对话）不得写账——向后兼容，不误记', () => {
    const file = path.join(dir, 'audit.jsonl');
    const v = writeScopeFor('server/tests/x.ts', undefined, file);
    expect(v.allowed).toBe(true);
    let raw = '';
    try {
      raw = readFileSync(file, 'utf8');
    } catch {
      raw = '';
    }
    expect(raw).toBe('');
  });

  it('⑥ 不传 logPath 时仍必须不抛错（默认路径写不进去也不得让写闸崩）', () => {
    expect(() => writeScopeFor('server/tests/x.ts', ['server/src'])).not.toThrow();
  });
});
