/**
 * 批次 1.4 · 前后端接口契约守护脚本测试。
 *
 * 被测脚本：scripts/check-api-contract.mjs（解析逻辑在 scripts/lib/api-contract.mjs）。
 * 判据：
 *   ① 当前仓库实跑 exit 0，输出含 C1/S1 的 PASS 摘要与总 PASS 行；
 *   ② `--json` 可解析且 ok=true，路由/调用/SSE 读数非空、无「无对应路由」清单；
 *   ③ `--self-test` 内置反证夹具（临时目录）3/3 通过、exit 0（不读写真实仓库）。
 * 注意：不断言「无消费者 = 某固定条数」——基线会变，硬判据只有「不存在无对应路由的调用」。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const script = path.join(repoRoot, 'scripts', 'check-api-contract.mjs');

const run = (args: string[]) =>
  spawnSync(process.execPath, [script, ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 60_000,
  });

type ContractReport = {
  ok: boolean;
  summary: { total: number; pass: number; warn: number; fail: number };
  data: {
    serverRoutes: { total: number; unique: number };
    clientCalls: { total: number; dynamicSkipped: number };
    unmatchedClientCalls: Array<{ method: string; path: string }>;
    unconsumedRoutes: Array<{ method: string; path: string }>;
    sse: { counts: { server: number; clientType: number; eventNames: number }; names: string[] };
    rawFetch: { total: number; files: Array<{ file: string; count: number }> };
  };
};

describe('批次 1.4 · 前后端接口契约守护', () => {
  it('① 当前仓库：客户端调用全部命中服务端路由（exit 0 + PASS 摘要）', () => {
    const r = run([]);
    expect(r.status, `stderr: ${r.stderr}\nstdout: ${r.stdout}`).toBe(0);
    expect(r.stdout).toContain('[PASS] C0');
    expect(r.stdout).toContain('[PASS] C1');
    expect(r.stdout).toContain('[PASS] S1');
    expect(r.stdout).toMatch(/PASS：\d+\/\d+ 项通过（PASS \d+ \/ WARN \d+ \/ FAIL 0）/);
  });

  it('② --json：ok=true，路由/调用/SSE 读数非空且无「无对应路由」清单', () => {
    const r = run(['--json']);
    expect(r.status, `stderr: ${r.stderr}\nstdout: ${r.stdout}`).toBe(0);
    const report = JSON.parse(r.stdout) as ContractReport;
    expect(report.ok).toBe(true);
    expect(report.summary.fail).toBe(0);
    expect(report.data.serverRoutes.unique).toBeGreaterThan(0);
    expect(report.data.clientCalls.total).toBeGreaterThan(0);
    expect(report.data.unmatchedClientCalls).toEqual([]);
    const { server, clientType, eventNames } = report.data.sse.counts;
    expect(server).toBeGreaterThan(0);
    expect(clientType).toBe(server);
    expect(eventNames).toBe(server);
    // C2 是 WARN：只记录读数，不断言固定条数
    expect(Array.isArray(report.data.unconsumedRoutes)).toBe(true);
  });

  it('③ --self-test：内置反证夹具 3/3 通过、exit 0（临时目录，不碰真实仓库）', () => {
    const r = run(['--self-test']);
    expect(r.status, `stderr: ${r.stderr}\nstdout: ${r.stdout}`).toBe(0);
    expect(r.stdout).toContain('[PASS] 自证 ①');
    expect(r.stdout).toContain('[PASS] 自证 ②');
    expect(r.stdout).toContain('[PASS] 自证 ③');
    expect(r.stdout).toContain('自证 PASS：3/3');
  });
});
