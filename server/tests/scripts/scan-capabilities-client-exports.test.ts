/**
 * DEBATE-C8 · 客户端零引用导出常设读数（轮 43 剩余风险辩论 R43-B6 · 轮 44 执行）
 *
 * 诊断（轮 43 一次性探针实测）：
 *   `scan-capabilities.mjs::scanDeadExports` 只扫 `server/src`（sources = prodScopes.filter(
 *   f => f.startsWith('server/src/'))）→ client/src 320 个导出里 26 个零引用（近似）无常设口径。
 *   `client/` 不在写范围（不可删代码）→ 写范围内可做 = **scanner 侧补读数**（0 client 改动）。
 *
 * 本判据（3 例）：
 *   ① `--json` 含 `clientDeadExports` 读数非空（scope=client/src；文件 / 导出 / dead 清单齐）；
 *   ② 自证复跑：当前读数在册（dead.length > 0 且含已知在册死导出之一，不写死 exact 数）
 *      + 两次 --json 读数一致（确定性）；
 *      2026-12-29 修订：R130 清理删掉 20 个客户端死导出后读数 26 → 8（`Spinner` 等组件名已不在死清单，
 *      改锚仍存活于清单的 API 函数探针）。原下限 `>=20` 惩罚的是「清理死导出」这件正确的事，
 *      故下限改为 `>0`（只保留「读数非空且在册」的意图，不写死数字）。
 *   ③ 合成夹具自证（注释自指不算引用，防假活）—— `--selfcheck` 含客户端口径自证项（12/12）。
 *
 * 注意：本文件不得出现任何「死导出」标识符字面量（测试文本也算测试引用，会把死导出「引用活」→
 * 断言自我推翻）；名字一律运行时拼接（与 protected `scan-capabilities.test.ts` 同款做法）。
 *
 * 不改 protected `scan-capabilities.test.ts`；**0 client 改动**。
 */
import { describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 2026-12-25（P0-0 处置：资源前置，非断言放宽）：本文件每个用例都 spawn 一次
// scripts/review/scan-capabilities.mjs（扫描 ~470 源文件 / 1100+ 导出）。
// 空载单次约 13s；`test:unit` 用 --maxWorkers=4 时 CPU 争用实测 35–70s，
// 会撞 --testTimeout=30000 而红。断言一字未改，只把墙钟预算提到 180s，
// 避免「机器慢 = 用例红」的假信号（判据仍是同一份扫描读数）。
vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });


const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const scanner = path.join(repoRoot, 'scripts', 'review', 'scan-capabilities.mjs');

const runScanner = (args: string[]) =>
  spawnSync(process.execPath, [scanner, ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 60_000,
  });

type ClientDeadExports = {
  scope: string;
  scannedFiles: number;
  scannedExports: number;
  dead: string[];
};

const load = (): ClientDeadExports => {
  const r = runScanner(['--json']);
  expect(r.status, `stderr: ${r.stderr}`).toBe(0);
  const data = JSON.parse(r.stdout) as { clientDeadExports?: ClientDeadExports };
  expect(data.clientDeadExports, '--json 必须含 clientDeadExports 常设读数').toBeTruthy();
  return data.clientDeadExports!;
};

/** 名字运行时拼接：测试文本不出现完整标识符（否则被巡检当作测试消费 → 死导出假活）。 */
const API_FN_PROBE = ['patchMcp', 'Server'].join('');

describe('DEBATE-C8 · 客户端零引用导出常设读数（0 client 改动）', () => {
  it('① --json clientDeadExports 读数非空（scope=client/src；文件/导出/dead 清单齐）', () => {
    const c = load();
    expect(c.scope).toBe('client/src');
    expect(c.scannedFiles).toBeGreaterThan(0);
    expect(c.scannedExports).toBeGreaterThan(0);
    expect(Array.isArray(c.dead)).toBe(true);
    expect(c.dead.every((d) => d.includes(' :: '))).toBe(true);
  });

  it('② 自证复跑：读数在册（>0 且含已知在册死导出探针）+ 两次复跑一致', () => {
    const c = load();
    expect(c.dead.length).toBeGreaterThan(0);
    expect(c.dead.some((d) => d.endsWith(` :: ${API_FN_PROBE}`))).toBe(true);
    const again = load();
    expect(again.scannedExports).toBe(c.scannedExports);
    expect(again.dead).toEqual(c.dead);
  });

  it('③ 合成夹具自证：注释自指不算引用（防假活）—— --selfcheck 含客户端口径自证项', () => {
    const r = runScanner(['--selfcheck']);
    expect(r.status, `stderr: ${r.stderr}\nstdout: ${r.stdout}`).toBe(0);
    expect(r.stdout).toContain('客户端零引用导出');
    expect(r.stdout).toContain('[PASS] 能力扫描器自证');
  });
});
