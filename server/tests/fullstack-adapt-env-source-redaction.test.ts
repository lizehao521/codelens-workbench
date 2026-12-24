/**
 * fullstack-adapt 对抗 prompt 源码脱敏（轮 20 · R20-C3 / C-04）。
 *
 * 背景：`.env.example` 自轮 19 C4 起会被扫描进 sources（config-consistency 的键名对齐
 * 需要它），而 FullstackAdversaryService 把 sources 全文拼进 primary/challenger 两条
 * prompt 送上游 LLM。模板按约定「不含真实密钥」，但真实工程里「就地填好 .env.example
 * 再忘了改回去」很常见 → 敏感键的**值**会随 prompt 外发（`.env` 仍被扫描器拒，这条负例
 * 由 tests/fullstack-adapt-env-example.test.ts 钉住，不在本文件范围）。
 *
 * 判据：① 敏感键（KEY/TOKEN/SECRET/PASSWORD…）的值打码为 ***，键名/注释/非敏感行不动；
 * ② 只对 `.env.example` 模板脱敏（.ts 源码原样，不误伤语义）；③ adversary 两处 prompt
 * 组装都走同一口径（静态接线闸，防回退成裸拼 f.content）。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildAdversarySourceBlock,
  isSensitiveEnvKey,
  redactEnvTemplateContent,
  sanitizeSourceForPrompt,
} from '../src/services/fullstack-adapt/source-redaction.js';

describe('env 模板敏感值脱敏', () => {
  it('敏感键的值 → ***，键名/注释/非敏感行/空值行不动', () => {
    const src = [
      '# 注释 LLM_SERVER_API_KEY=keep-me',
      'LLM_SERVER_API_KEY=sk-real-123',
      'AGENT_APPROVAL_SECRET=REPLACE_WITH_RANDOM_32_BYTES',
      'TRIAL_BASE_URL=http://127.0.0.1:8787/v1',
      'AGENT_DB_PATH=',
      'export DB_PASSWORD=hunter2',
      'MODEL_REFRESH_INTERVAL_MS=3600000',
    ].join('\n');
    const out = redactEnvTemplateContent(src);
    expect(out).toContain('LLM_SERVER_API_KEY=***');
    expect(out).toContain('AGENT_APPROVAL_SECRET=***');
    expect(out).toContain('DB_PASSWORD=***');
    expect(out).not.toContain('sk-real-123');
    expect(out).not.toContain('hunter2');
    expect(out).not.toContain('REPLACE_WITH_RANDOM_32_BYTES');
    expect(out).toContain('TRIAL_BASE_URL=http://127.0.0.1:8787/v1');
    expect(out).toContain('MODEL_REFRESH_INTERVAL_MS=3600000');
    expect(out).toContain('AGENT_DB_PATH=');
    expect(out).toContain('# 注释 LLM_SERVER_API_KEY=keep-me');
    // 行数不变（逐行映射，不吞行）
    expect(out.split('\n')).toHaveLength(src.split('\n').length);
  });

  it('isSensitiveEnvKey：分词命中 KEY/TOKEN/SECRET/PASSWORD…；普通键不误伤', () => {
    expect(isSensitiveEnvKey('LLM_SERVER_API_KEY')).toBe(true);
    expect(isSensitiveEnvKey('auth_token')).toBe(true);
    expect(isSensitiveEnvKey('DB_PASSWORD')).toBe(true);
    expect(isSensitiveEnvKey('TRIAL_DAILY_LIMIT')).toBe(false);
    expect(isSensitiveEnvKey('MODEL_SOURCE_URL')).toBe(false);
    expect(isSensitiveEnvKey('HOST')).toBe(false);
  });

  it('sanitizeSourceForPrompt：只对 .env.example 脱敏；.ts 原样', () => {
    const env = 'LLM_SERVER_API_KEY=sk-1\nHOST=127.0.0.1';
    expect(sanitizeSourceForPrompt('client/.env.example', env)).toContain('LLM_SERVER_API_KEY=***');
    expect(sanitizeSourceForPrompt('client/.env.example', env)).toContain('HOST=127.0.0.1');
    const ts = 'const k = "LLM_SERVER_API_KEY=sk-1";';
    expect(sanitizeSourceForPrompt('client/src/a.ts', ts)).toBe(ts);
  });

  it('buildAdversarySourceBlock：.env.example 值已打码、.ts 内容原样（prompt 实参）', () => {
    const block = buildAdversarySourceBlock([
      { relativePath: 'client/.env.example', content: 'LLM_SERVER_API_KEY=sk-live-xyz\nHOST=127.0.0.1' },
      { relativePath: 'client/src/a.ts', content: 'export const x = 1;' },
    ]);
    expect(block).toContain('### 路径: client/.env.example');
    expect(block).toContain('LLM_SERVER_API_KEY=***');
    expect(block).not.toContain('sk-live-xyz');
    expect(block).toContain('export const x = 1;');
  });

  it('接线闸：adversary 两处 prompt 组装都走 buildAdversarySourceBlock（不再裸拼 f.content）', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const src = readFileSync(
      path.join(here, '../src/services/fullstack-adapt/fullstack-adversary.service.ts'),
      'utf8',
    );
    expect(src).toContain('buildAdversarySourceBlock(sources)');
    expect(src).not.toContain('${f.content}');
  });
});
