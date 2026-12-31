/**
 * 判据（R132-C3）：自用探针的接线判定必须是行为验证，不得是源码子串检查；
 * 且不得自带第二份 URI scheme 正则拷贝；破坏接线时探针必须红。
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PROBE = join(ROOT, 'docs', 'review', '_r122_dogfood.mjs');
const MANAGER = join(ROOT, 'server', 'src', 'services', 'mcp', 'mcp-manager.service.ts');

const runProbe = (env: Record<string, string> = {}) => {
  const r = spawnSync(process.execPath, [PROBE], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120000,
    env: { ...process.env, ...env },
  });
  return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
};

describe('R132-C3 探针接线行为验证', () => {
  it('探针源码不得含源码子串接线检查与本地 URI scheme 正则拷贝', () => {
    const src = readFileSync(PROBE, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(src).not.toContain('wired.includes');
    expect(src).not.toContain('callsResolver');
    expect(src).not.toContain('importsResolver');
    expect(src).not.toContain('URI_SCHEME_RE');
    expect(src).not.toContain('isPathArg');
  });

  it('正常实现：探针 PASS', () => {
    const r = runProbe();
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('PASS 自用验用');
  });

  it('旧解析器破坏桩：探针 FAIL', () => {
    const r = runProbe({ CODELENS_MCP_RESOLVER: 'docs/review/_r130_broken_resolver.mjs' });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain('FAIL 自用验用');
  });

  it('接线摘掉（resolveSpawnEntry 不解析路径）：探针 FAIL', () => {
    const r = runProbe({ CODELENS_MCP_RESOLVER: 'docs/review/_r132_broken_wiring.mjs' });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain('FAIL 自用验用');
  });

  it('manager 调用改写成多行/换参数名但保留真实接线：探针仍 PASS', () => {
    const orig = readFileSync(MANAGER, 'utf8');
    const find = 'const entry = resolveSpawnEntry(config, scrubEnv);';
    expect(orig).toContain(find);
    const mutated = orig.replace(find, 'const entry = resolveSpawnEntry(\n        config,\n        scrubEnv,\n      );');
    try {
      writeFileSync(MANAGER, mutated, 'utf8');
      const r = runProbe();
      expect(r.status, r.out).toBe(0);
      expect(r.out).toContain('PASS 自用验用');
    } finally {
      writeFileSync(MANAGER, orig, 'utf8');
    }
  });
});
