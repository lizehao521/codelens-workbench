/**
 * 轮 19 · R19-C4 判据：`.env.example` 必须被扫描并参与键名对齐比对；`.env` 必须仍被拒。
 *
 * 现状（改前）：`.env.example` 扩展名被算成 `.example` → UNSUPPORTED_FILE（content=''）
 * → 「.env.example 键名对齐」恒空转；且 front 查找用 `endsWith('/.env.example')`
 * 会把 server 的文件当前端。
 * 目标：只放行 `.env.example`（模板，非密钥）；`.env` 仍 UNSUPPORTED（adversary 模式会把
 * sources 内容整体送 LLM，绝不能把真密钥读进上下文）；前/后查找精确到层。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { scanFiles } from '../src/services/fullstack-adapt/adapt-file-scanner.js';
import { checkConfigConsistency } from '../src/services/fullstack-adapt/dimension-checkers/config-consistency.checker.js';
import { loadAdaptConfig } from '../src/services/fullstack-adapt/config.js';
import type { ScannedFile } from '../src/services/fullstack-adapt/adapt-file-scanner.js';

const config = loadAdaptConfig({});
let sandboxRoot: string;

function filesOf(relativePath: string, layer: '前端层' | '后端层', content: string): ScannedFile {
  return {
    relativePath, absolutePath: relativePath, layer, extension: '.env.example',
    size: content.length, content,
  };
}

beforeEach(() => {
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-r19c4-'));
  mkdirSync(path.join(sandboxRoot, 'client'), { recursive: true });
  mkdirSync(path.join(sandboxRoot, 'server'), { recursive: true });
  writeFileSync(path.join(sandboxRoot, 'client/.env.example'), 'VITE_API_URL=http://x\nSHARED=1\n', 'utf8');
  writeFileSync(path.join(sandboxRoot, 'server/.env.example'), 'PORT=3000\nSHARED=1\n', 'utf8');
  writeFileSync(path.join(sandboxRoot, 'server/.env'), 'SECRET=top-secret-value\n', 'utf8');
});

afterEach(() => {
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('R19-C4 · .env.example 扫描放行（.env 仍拒）', () => {
  it('client/.env.example 被读取（extension=.env.example，无 skipReason，content 非空）', async () => {
    const files = await scanFiles('client', '前端层', sandboxRoot, undefined, config);
    const env = files.find((f) => f.relativePath === 'client/.env.example');
    expect(env).toBeDefined();
    expect(env!.skipReason).toBeUndefined();
    expect(env!.extension).toBe('.env.example');
    expect(env!.content).toContain('VITE_API_URL');
  });

  it('server/.env 仍 UNSUPPORTED_FILE 且 content 为空（密钥绝不进上下文）', async () => {
    const files = await scanFiles('server', '后端层', sandboxRoot, undefined, config);
    const env = files.find((f) => f.relativePath === 'server/.env');
    expect(env).toBeDefined();
    expect(env!.skipReason).toBe('UNSUPPORTED_FILE');
    expect(env!.content).toBe('');
    const example = files.find((f) => f.relativePath === 'server/.env.example');
    expect(example!.skipReason).toBeUndefined();
    expect(example!.content).toContain('PORT=3000');
  });
});

describe('R19-C4 · .env.example 键名对齐不再空转、前后端不串', () => {
  it('前后端键名差异被报出（server 文件在数组前面也不串层）', () => {
    const files: ScannedFile[] = [
      filesOf('server/.env.example', '后端层', 'PORT=3000\nSHARED=1\n'),
      filesOf('client/.env.example', '前端层', 'VITE_API_URL=http://x\nSHARED=1\n'),
    ];
    const changes = checkConfigConsistency(files, config);
    const env = changes.filter((c) => c.description.includes('.env.example 键名'));
    expect(env.some((c) => c.description.includes('VITE_API_URL') && c.description.includes('仅前端存在'))).toBe(true);
    expect(env.some((c) => c.description.includes('PORT') && c.description.includes('仅后端存在'))).toBe(true);
  });

  it('只有 server/.env.example → 不得把 server 的文件当前端（无 env 差异）', () => {
    const files: ScannedFile[] = [filesOf('server/.env.example', '后端层', 'PORT=3000\n')];
    const env = checkConfigConsistency(files, config).filter((c) => c.description.includes('.env.example 键名'));
    expect(env).toHaveLength(0);
  });
});
