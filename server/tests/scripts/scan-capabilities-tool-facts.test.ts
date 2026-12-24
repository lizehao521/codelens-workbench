/**
 * DEBATE-C6 · 工具事实表扫描窗口（轮 43 剩余风险辩论 R43-B3 · 轮 44 执行）
 *
 * 诊断（轮 43 实测）：
 *   `scan-capabilities.mjs::scanTools` 只从 `export const … = {` 起取 **800 字符窗口**做正则 →
 *   长 description / inputSchema 把 `risk:` / `approvalMode:` 推到窗口之外
 *   → `--tools` 30 个工具中 `risk=null` 11 个、`approval=null` 12 个（不是工具缺声明：29 文件全有 risk）。
 *
 * 本判据（3 例）：
 *   ① `--tools` risk 字段 null 数 = 0（30/30 有 risk）；
 *   ② `--tools` approval 字段 null 数 = 0（30/30 有 approvalMode）；
 *   ③ 合成夹具自证（窗口截断防假活）：`fs-write.tool.ts` 的 risk 距 `export const` > 800 字符
 *      （旧窗口必然截断）→ 修后仍能取到 medium/soft；抽样 sys.exec=high/hard、merge.adapt=high/hard。
 *
 * 不改 protected `scan-capabilities.test.ts`（只断言 name/wireName）。
 */
import { describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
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

type ToolDef = {
  name: string | null;
  wireName: string | null;
  risk: string | null;
  approvalMode: string | null;
  file: string;
};

const loadDefs = (): ToolDef[] => {
  const r = runScanner(['--json']);
  expect(r.status, `stderr: ${r.stderr}`).toBe(0);
  const data = JSON.parse(r.stdout) as { tools: { defs: ToolDef[] } };
  return data.tools.defs;
};

const toolLines = (): string[] => {
  const r = runScanner(['--tools']);
  expect(r.status, `stderr: ${r.stderr}`).toBe(0);
  return r.stdout.trim().split('\n').filter((l) => l.length > 0);
};

describe('DEBATE-C6 · 工具事实表扫描窗口（对象块取代 800 字符窗口）', () => {
  it('① --tools risk 字段 null 数 = 0（30/30 有 risk 声明）', () => {
    const lines = toolLines();
    expect(lines).toHaveLength(30);
    expect(lines.filter((l) => l.includes('risk=null'))).toHaveLength(0);
    const defs = loadDefs();
    expect(defs).toHaveLength(30);
    expect(defs.every((d) => typeof d.risk === 'string' && d.risk.length > 0)).toBe(true);
  });

  it('② --tools approval 字段 null 数 = 0（30/30 有 approvalMode 声明）', () => {
    const lines = toolLines();
    expect(lines.filter((l) => l.includes('approval=null'))).toHaveLength(0);
    const defs = loadDefs();
    expect(defs.every((d) => typeof d.approvalMode === 'string' && d.approvalMode.length > 0)).toBe(true);
  });

  it('③ 合成夹具自证（窗口截断防假活）：risk 落在 800 字符窗口之外仍能取到', () => {
    // 真实夹具：fs-write.tool.ts 的 risk 声明距 `export const fsWriteTool` 起点 > 800 字符
    // → 旧实现 src.slice(m.index, m.index + 800) 必然截断（曾输出 risk=null 假阴性）。
    const src = readFileSync(path.join(repoRoot, 'server/src/tools/builtin/fs-write.tool.ts'), 'utf8');
    const declAt = src.search(/export\s+const\s+fsWriteTool/);
    const riskAt = src.search(/\brisk:\s*'/);
    expect(declAt).toBeGreaterThanOrEqual(0);
    expect(riskAt - declAt).toBeGreaterThan(800);

    const defs = loadDefs();
    const fsWrite = defs.find((d) => d.name === 'fs.write');
    expect(fsWrite).toBeTruthy();
    expect(fsWrite!.risk).toBe('medium');
    expect(fsWrite!.approvalMode).toBe('soft');
    // 抽样（跨文件）：sys.exec = high/hard；merge.adapt = high/hard
    const sysExec = defs.find((d) => d.name === 'sys.exec');
    expect(sysExec?.risk).toBe('high');
    expect(sysExec?.approvalMode).toBe('hard');
    const mergeAdapt = defs.find((d) => d.name === 'merge.adapt');
    expect(mergeAdapt?.risk).toBe('high');
    expect(mergeAdapt?.approvalMode).toBe('hard');
  });
});
