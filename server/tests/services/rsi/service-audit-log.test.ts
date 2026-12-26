/**
 * B-2 服务层审计落盘判据：
 *  - 落盘真读回：调一次 → 读文件 → 1 行、JSON.parse 成功、event/auditId/actor/detail 齐、
 *    at 是毫秒时间戳且可转日期；
 *  - 追加语义：调两次 → 2 行，第一行内容不变；
 *  - 路径分流：写的不是 `.self-upgrade/baseline-audit.jsonl`（防混入重锚审计解析器）；
 *  - 写失败可观测（ENOTDIR 夹具）：返回 false、失败计数 +1、最近错误非空，且不抛错。
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  appendServiceAudit,
  getLastServiceAuditError,
  getServiceAuditFailures,
} from '../../../src/services/rsi/service-audit-log.js';

let tmpRoot: string;
let savedEnv: string | undefined;

beforeEach(() => {
  tmpRoot = mkdtempSync(path.join(tmpdir(), 'svc-audit-'));
  savedEnv = process.env.SERVICE_AUDIT_LOG_PATH;
});

afterEach(() => {
  rmSync(tmpRoot, { recursive: true, force: true });
  if (savedEnv === undefined) delete process.env.SERVICE_AUDIT_LOG_PATH;
  else process.env.SERVICE_AUDIT_LOG_PATH = savedEnv;
});

function readLines(p: string): string[] {
  if (!existsSync(p)) return [];
  return readFileSync(p, 'utf8')
    .split('\n')
    .filter(Boolean);
}

describe('appendServiceAudit 落盘', () => {
  it('调一次 → 文件真被写入，读回字段齐全且 at 为可解析毫秒时间戳', () => {
    const logPath = path.join(tmpRoot, 'service-audit.jsonl');
    const payload = { itemCount: 2, rel: 'kb/lesson.md', hash8: 'abc12345' };

    const ok = appendServiceAudit('lesson-deposit', payload, 'sess-001', logPath);
    expect(ok).toBe(true);

    const lines = readLines(logPath);
    expect(lines).toHaveLength(1);
    const row = JSON.parse(lines[0]!) as Record<string, unknown>;

    expect(row.event).toBe('lesson-deposit');
    expect(typeof row.auditId).toBe('string');
    expect((row.auditId as string).length).toBeGreaterThan(0);
    expect(row.actor).toBe('sess-001');
    expect(row.detail).toEqual(payload);

    const at = row.at;
    expect(typeof at).toBe('number');
    expect(Number.isInteger(at)).toBe(true);
    const date = new Date(at as number);
    expect(Number.isNaN(date.getTime())).toBe(false);
    // 毫秒量级：晚于 2001-09-09、早于 2100-01-01
    expect(at as number).toBeGreaterThan(999_999_999_999);
    expect(at as number).toBeLessThan(4_102_444_800_000);
  });

  it('追加语义：调两次 → 2 行，第一行内容不变', () => {
    const logPath = path.join(tmpRoot, 'service-audit.jsonl');

    appendServiceAudit('propose-stage', { proposalId: 'p-1' }, 'internal', logPath);
    const first = readLines(logPath)[0]!;
    const firstRow = JSON.parse(first) as Record<string, unknown>;

    appendServiceAudit('propose-stage', { proposalId: 'p-2' }, 'internal', logPath);
    const lines = readLines(logPath);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(first);
    expect(JSON.parse(lines[0]!)).toEqual(firstRow);

    const second = JSON.parse(lines[1]!) as Record<string, unknown>;
    expect((second.detail as Record<string, unknown>).proposalId).toBe('p-2');
  });

  it('路径分流：写入的不是重锚审计 baseline-audit.jsonl', () => {
    const logPath = path.join(tmpRoot, 'svc-only.jsonl');
    appendServiceAudit('mcp-config-save', { count: 1 }, 'internal', logPath);

    expect(path.basename(logPath)).not.toBe('baseline-audit.jsonl');
    expect(existsSync(path.join(tmpRoot, 'baseline-audit.jsonl'))).toBe(false);
    const row = JSON.parse(readLines(logPath)[0]!) as Record<string, unknown>;
    expect(row.event).toBe('mcp-config-save');
  });

  it('env SERVICE_AUDIT_LOG_PATH 可作为缺省路径（不传 logPath 时）', () => {
    const envPath = path.join(tmpRoot, 'via-env.jsonl');
    process.env.SERVICE_AUDIT_LOG_PATH = envPath;

    const ok = appendServiceAudit('mcp-config-save', { count: 3 }, 'internal');
    expect(ok).toBe(true);
    expect(readLines(envPath)).toHaveLength(1);
  });
});

describe('appendServiceAudit 写失败可观测（ENOTDIR 夹具）', () => {
  it('不可写路径 → 返回 false、失败计数 +1、最近错误非空，且不抛错阻断业务', () => {
    const plainFile = path.join(tmpRoot, 'plain.jsonl');
    writeFileSync(plainFile, 'x\n');
    // plainFile 是普通文件，其下再开子路径 → ENOTDIR
    const badPath = path.join(plainFile, 'sub', 'x.jsonl');

    const before = getServiceAuditFailures();
    let threw = false;
    let ret: unknown;
    try {
      ret = appendServiceAudit('rsi-bridge-evidence', { sessionId: 's' }, 'internal', badPath);
    } catch {
      threw = true;
    }

    expect(threw).toBe(false); // 审计不得阻断业务
    expect(ret).toBe(false);
    expect(getServiceAuditFailures()).toBe(before + 1);
    expect(getLastServiceAuditError()).not.toBeNull();
    expect((getLastServiceAuditError() as string).length).toBeGreaterThan(0);
  });
});
