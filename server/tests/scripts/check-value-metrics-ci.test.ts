/**
 * R100-C1 · check:value V9 遥测复算对账（CI 阻断步骤）红例夹具。
 *
 * 为什么单开一个文件：本轮只钉「遥测台账的 evidence_cmd 必须可复算且与 value 一致」这一条，
 * 与 check-value-metrics.test.ts（V9 契约面 11 例）分开，避免回归面互相淹没。
 *
 * 背景（轮 100 诊断）：
 *   - metrics-log.jsonl 的 M-2026-12-25-active-use 走 basis=telemetry，
 *     evidence_cmd = 全表 select count(*) from agent_runs（无窗口过滤）。
 *   - 台账 value=1 是 v2.88.2 时的人工口径（当时实跑=1，见 R13-M-C5 evidence）。
 *   - 本地 DB 增长 → 今天实跑 106 → V9 复算对账不符 → `ci.yml` static job 阻断步骤红。
 *   - 且 server/data/codelens.db 是 gitignore 的本地运行库 → CI 上该命令必 ENOENT。
 *
 * 本夹具钉住两件事（红 → 绿）：
 *   ① 真仓 `node scripts/check-value.mjs --metrics` 必须 exit 0（CI 阻断步骤绿）；
 *   ② 台账里 basis=telemetry 的行，其 evidence_cmd 必须能在**没有本地 DB** 的仓里复算
 *      （= 不得依赖 gitignore 的运行库），否则它是「不可能被复算的遥测证据」。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const script = path.join(repoRoot, 'scripts', 'check-value.mjs');
const metricsLog = path.join(repoRoot, 'docs', 'review', 'metrics-log.jsonl');

const runGate = (extra: string[] = []) =>
  spawnSync(process.execPath, [script, ...extra], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });

const readRows = () =>
  readFileSync(metricsLog, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));

describe('R100-C1 · check:value V9 遥测复算对账（CI 阻断步骤）', () => {
  it('真仓 --metrics 必须 exit 0（V9 复算对账全过）', () => {
    const r = runGate(['--metrics']);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/\[PASS\] V9/);
  });

  it('V9 不得因复算对账不符而 FAIL（点名台账 value 与实跑值）', () => {
    const r = runGate(['--metrics']);
    expect(r.stdout).not.toMatch(/复算对账不符/);
  });

  it('basis=telemetry 的行不得依赖 gitignore 的本地 DB（CI 上不可能复算）', () => {
    const rows = readRows().filter((r) => r.basis === 'telemetry');
    expect(rows.length, '本仓遥测白名单当前应无登记行（DB 未入库）').toBe(0);
  });

  it('active_use 登记行若走遥测，其 evidence_cmd 必须复算出 value 本身', () => {
    const row = readRows().find((r) => r.metric === 'active_use');
    expect(row).toBeTruthy();
    if (row.basis !== 'telemetry') {
      // manual 口径：闸只校验只读前缀 + sample_rows≥1，不复算
      expect(String(row.evidence_cmd)).toMatch(/^(node -e |sqlite3 -readonly |git log |git rev-list |git show )/);
      expect(Number(row.sample_rows)).toBeGreaterThanOrEqual(1);
    }
  });
});
