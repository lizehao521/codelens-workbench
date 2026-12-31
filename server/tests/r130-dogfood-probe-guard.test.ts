/**
 * 判据（R130-C2）：自用探针 `_r122_dogfood.mjs` 必须加载真实解析器（非字符串复算），
 * 且对旧行为有判别力 —— 把解析器退回 `path.resolve(cwd, arg)` 时探针必须红。
 */
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const DOGFOOD = join(ROOT, 'docs', 'review', '_r122_dogfood.mjs');
const BROKEN = 'docs/review/_r130_broken_resolver.mjs';

/** 探针用动态 import 加载真实 .ts → 依赖 Node 的类型剥离（>=22.18 默认开启；本机 v22.23.4 实测可用）。 */
const runProbe = (env) => {
  const r = spawnSync(process.execPath, [DOGFOOD], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120000,
    env: { ...process.env, ...(env || {}) },
  });
  const err = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  if (/ERR_UNKNOWN_FILE_EXTENSION|Unknown file extension/i.test(err)) {
    throw new Error(`环境前提不满足：探针需 Node 支持 TS 类型剥离（当前 ${process.version}）；${err}`);
  }
  return r;
};

describe('R130-C2 自用探针加载真实实现且能打红旧行为', () => {
  it('正常实现：探针 exit 0 且 PASS', () => {
    const r = runProbe();
    expect(r.status, `${r.stdout ?? ''}${r.stderr ?? ''}`).toBe(0);
    expect(r.stdout).toContain('PASS 自用验用');
  });

  it('破坏验证：退回 path.resolve(cwd,arg) 时探针必须红', () => {
    const r = runProbe({ CODELENS_MCP_RESOLVER: BROKEN });
    expect(r.status, '旧行为下探针必须非 0').not.toBe(0);
    expect(r.stdout).toContain('FAIL 自用验用');
  });
});
