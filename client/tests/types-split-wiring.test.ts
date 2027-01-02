/**
 * R149-B4 characterization：client/src/types/index.ts 按领域原样切到 *.ts，index.ts 只留聚合 export *。
 * attribution=human（tests 属人所有）。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/types');
const PARTS = ['core', 'session', 'tools', 'run-report', 'run-audit', 'message', 'approvals', 'settings', 'sse', 'chat'] as const;
const read = (f: string) => readFileSync(path.join(DIR, f), 'utf8');

describe('R149-B4 client/src/types 拆分', () => {
  it('index.ts 是纯聚合入口：10 条 export *、无任何声明、≤300 行', () => {
    const idx = read('index.ts');
    expect(idx.split('\n').length).toBeLessThanOrEqual(300);
    for (const p of PARTS) expect(idx).toContain(`export * from './${p}';`);
    expect(idx).not.toMatch(/^export (interface|type) \w+/m);
    expect(idx).toContain('CodeLens 全局类型定义');
  });

  it('切片文件各自 ≤300 行，80 个导出声明零重复、总数守恒', () => {
    const seen = new Map<string, string>();
    let total = 0;
    for (const p of PARTS) {
      const t = read(`${p}.ts`);
      expect(t.split('\n').length, p).toBeLessThanOrEqual(300);
      const names = [...t.matchAll(/^export (?:type|interface) (\w+)/gm)].map((m) => m[1]);
      expect(names.length, p).toBeGreaterThan(0);
      for (const n of names) {
        expect(seen.has(n), `${n} 在 ${seen.get(n)} 与 ${p} 重复`).toBe(false);
        seen.set(n, p);
      }
      total += names.length;
    }
    expect(total).toBe(80);
    expect(seen.get('ServerSession')).toBe('session');
    expect(seen.get('RunReport')).toBe('run-report');
    expect(seen.get('Message')).toBe('message');
    expect(seen.get('AgentDonePayload')).toBe('sse');
    expect(seen.get('ErrorCode')).toBe('chat');
  });

  it('只拆不改：关键字段与跨包重导出原样保留', () => {
    expect(read('session.ts')).toContain('thinkingLevel?: ThinkingLevel;');
    expect(read('session.ts')).toContain('summary?: { at: number; text: string } | string | null;');
    expect(read('run-report.ts')).toContain('failure?: import(\'./failure-trio\').FailureTrio;');
    expect(read('run-report.ts')).toContain("export type { FailureRecovery, FailureTrio } from './failure-trio';");
    expect(read('message.ts')).toContain('content: Segment[];');
    expect(read('sse.ts')).toContain("export type { AgentStreamRequest } from '@contracts/agent-stream';");
    expect(read('tools.ts')).toContain("export type ApprovalMode = 'none' | 'soft' | 'hard' | 'two_step';");
  });
});
