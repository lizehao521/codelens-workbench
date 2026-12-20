/**
 * `codelens` CLI 入口冒烟（bin/codelens.mjs）—— 对着真实 createApp 实例跑：
 *  1. --version / --help 不依赖服务；
 *  2. health --json 打到 /api/health，读回版本与 db 读数；
 *  3. sessions list --json 打到 /api/v1/sessions，能看到库里的会话；
 *  4. config set/show 只写 CODELENS_CONFIG 指定的临时文件（不碰用户真实配置）。
 * 不启动 mock 上游、不验证 ask（ask 需要 API Key，属于手工回归）。
 */

import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createRuntime, type Runtime } from '../src/runtime.js';

const execFileAsync = promisify(execFile);
const CLI = path.resolve(process.cwd(), '..', 'bin', 'codelens.mjs');

let runtime: Runtime;
let server: http.Server;
let base: string;
let tmpRoot: string;
let env: NodeJS.ProcessEnv;

async function runCli(args: string[]): Promise<{ stdout: string; stderr: string }> {
  const { stdout, stderr } = await execFileAsync(process.execPath, [CLI, ...args], {
    env,
    timeout: 20_000,
  });
  return { stdout, stderr };
}

beforeEach(async () => {
  tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-cli-'));
  runtime = createRuntime({ dbPath: path.join(tmpRoot, 'cli.db') });
  const app = createApp({ runtime, autoStartModelSync: false });
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  env = {
    ...process.env,
    CODELENS_BASE_URL: base,
    CODELENS_CONFIG: path.join(tmpRoot, 'cli.json'),
  };
  delete env.CODELENS_API_KEY;
  delete env.CODELENS_PROVIDER;
  delete env.CODELENS_MODEL;
});

afterEach(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
  await runtime.close();
  rmSync(tmpRoot, { recursive: true, force: true });
});

describe('codelens CLI', () => {
  it('--version 与 --help 可用', async () => {
    const v = await runCli(['--version']);
    expect(v.stdout).toContain('codelens-cli');
    const h = await runCli(['--help']);
    expect(h.stdout).toContain('codelens status');
    expect(h.stdout).toContain('codelens ask');
  });

  it('health --json 返回真实健康读数', async () => {
    const { stdout } = await runCli(['health', '--json']);
    const json = JSON.parse(stdout);
    expect(json.status).toBeTruthy();
    expect(typeof json.version).toBe('string');
    expect(json.db).toBeTruthy();
    expect(json.db.ok).toBe(true);
  });

  it('sessions list --json 能看到服务端会话', async () => {
    // 会话按设备令牌作用域隔离：创建时带 X-Device-Token，CLI 配置里放同一令牌
    const deviceToken = 'dt_0123456789abcdef01234567';
    writeFileSync(env.CODELENS_CONFIG as string, JSON.stringify({ deviceToken }));
    const created = await fetch(`${base}/api/v1/sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Device-Token': deviceToken },
      body: JSON.stringify({ provider: 'custom', model: 'm', title: 'CLI 可见的会话' }),
    });
    expect(created.status).toBe(201);
    const { session } = await created.json();

    const { stdout } = await runCli(['sessions', 'list', '--json']);
    const items = JSON.parse(stdout);
    expect(Array.isArray(items)).toBe(true);
    expect(items.some((s: { id: string }) => s.id === session.id)).toBe(true);
  });

  it('config set/show 只写临时配置文件', async () => {
    await runCli(['config', 'set', 'provider=custom', 'model=my-model']);
    const saved = JSON.parse(readFileSync(env.CODELENS_CONFIG as string, 'utf8'));
    expect(saved.provider).toBe('custom');
    expect(saved.model).toBe('my-model');
    const { stdout } = await runCli(['config', 'show']);
    expect(stdout).toContain('my-model');
  });

  it('缺少 API Key 时 ask 给出可行动提示并以非 0 退出', async () => {
    let failed = false;
    try {
      await runCli(['ask', '你好']);
    } catch (err) {
      failed = true;
      const e = err as { code?: number; stderr?: string };
      expect(e.code).toBe(2);
      expect(String(e.stderr)).toContain('缺少 API Key');
    }
    expect(failed).toBe(true);
  });
});
