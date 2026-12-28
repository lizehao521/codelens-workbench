/**
 * check:value · V9 指标登记台账（--metrics 通道）红例夹具（R12-3 · 档 C 人工登记 + 反假绿）。
 * 与 check-value.test.ts 分开：本文件只钉 V9（manual 证据命令 / 窗口 30±3 天 / 禁重复 / telemetry 白名单 + 可复算）。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const script = path.join(repoRoot, 'scripts', 'check-value.mjs');

const run = (cwd: string, extra: string[] = []) => {
  const local = path.join(cwd, 'scripts', 'check-value.mjs');
  const target = existsSync(local) ? local : script;
  return spawnSync(process.execPath, [target, ...extra], { cwd, encoding: 'utf8', timeout: 60_000 });
};

const entry = (over: Record<string, unknown> = {}) => ({
  id: 'R10-C1',
  round: 10,
  type: '增强',
  who_uses: '本人',
  calls_30d: '无观测',
  alt_cost: '高',
  verdict: '立项',
  recheck_date: '2027-01-25',
  exempt: false,
  ...over,
});

const project = () => ({
  window: { start: '2026-11-26', end: '2026-12-25' },
  recheck_date: '2027-01-25',
  source: 'fixture',
  freeze: false,
  metrics: {
    主动自用频次: { target: '≥8 次/30 天', value: '无观测', streak_fail: 1, action: '外循环产品线冻结' },
    维护成本: { target: '≤3 h/周', value: '未测', streak_fail: 1, action: '提「转方法论仓」议案' },
    外部使用方: { target: '≥1 或明确不做对外', value: '0（仅本人）', streak_fail: 1, action: '不再按产品路线投入' },
  },
});

function fixture(opts: { entries: unknown[]; metrics?: string }) {
  const dir = mkdtempSync(join(os.tmpdir(), 'value-metrics-'));
  mkdirSync(join(dir, 'scripts', 'lib'), { recursive: true });
  mkdirSync(join(dir, 'docs', 'review'), { recursive: true });
  copyFileSync(script, join(dir, 'scripts', 'check-value.mjs'));
  copyFileSync(path.join(repoRoot, 'scripts', 'lib', 'gate-root.mjs'), join(dir, 'scripts', 'lib', 'gate-root.mjs'));
  copyFileSync(path.join(repoRoot, 'scripts', 'lib', 'value-metrics.mjs'), join(dir, 'scripts', 'lib', 'value-metrics.mjs'));
  copyFileSync(path.join(repoRoot, 'scripts', 'lib', 'value-facts.mjs'), join(dir, 'scripts', 'lib', 'value-facts.mjs'));
  copyFileSync(path.join(repoRoot, 'scripts', 'lib', 'value-recompute.mjs'), join(dir, 'scripts', 'lib', 'value-recompute.mjs'));
  const enumSrc = path.join(repoRoot, 'docs', 'review', 'type-enum.json');
  if (existsSync(enumSrc)) copyFileSync(enumSrc, join(dir, 'docs', 'review', 'type-enum.json'));
  writeFileSync(
    join(dir, 'RSI-REVIEW-LOG-NEW.md'),
    '# 日志\n\n<!-- value-check: since=R10-C1 -->\n\n- **R10-C1｜增强｜需求#用户**：v4.1 文档补丁；判据= check:value；闸门= 不放宽；账本= 不动\n',
  );
  writeFileSync(
    join(dir, 'docs', 'review', 'value-check.json'),
    JSON.stringify({ since: 'R10-C1', project: project(), entries: opts.entries }, null, 2),
  );
  if (opts.metrics !== undefined) writeFileSync(join(dir, 'docs', 'review', 'metrics-log.jsonl'), opts.metrics);
  return dir;
}

/** 一条合法的 manual 指标登记行（覆盖式传参即可造红例）。 */
const metricRow = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    id: 'M-test-1',
    metric: 'active_use',
    window_start: '2026-11-26',
    window_end: '2026-12-25',
    value: '1',
    unit: 'commits',
    basis: 'manual',
    evidence_cmd: 'node -e "1"',
    sample_rows: 1,
    registrant: '本人',
    at: '2026-12-26',
    ...over,
  });

describe('check:value · V9 指标登记台账', () => {
  it('红例一：basis=manual 缺 evidence_cmd → FAIL', () => {
    const dir = fixture({ entries: [entry()], metrics: metricRow({ evidence_cmd: '' }) });
    const r = run(dir, ['--metrics']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/\[FAIL\] V9/);
    expect(r.stdout).toContain('evidence_cmd');
  });

  it('红例七：evidence_cmd 非只读命令（写操作/网络）→ FAIL（R13 · D2-H6 最小收紧）', () => {
    const dir = fixture({ entries: [entry()], metrics: metricRow({ evidence_cmd: 'rm -rf /tmp/x && curl http://a/b' }) });
    const r = run(dir, ['--metrics']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/\[FAIL\] V9/);
    expect(r.stdout).toContain('只读命令');
  });

  it('红例二：窗口跨度不足（9 天，不在 30±3 天）→ FAIL', () => {
    const dir = fixture({ entries: [entry()], metrics: metricRow({ window_start: '2026-12-01', window_end: '2026-12-10' }) });
    const r = run(dir, ['--metrics']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/\[FAIL\] V9/);
    expect(r.stdout).toContain('不在 30±3 天');
  });

  it('红例三：同 metric 同窗口重复登记 → FAIL', () => {
    const metrics = [metricRow({ id: 'M-test-1' }), metricRow({ id: 'M-test-2' })].join('\n');
    const dir = fixture({ entries: [entry()], metrics });
    const r = run(dir, ['--metrics']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/\[FAIL\] V9/);
    expect(r.stdout).toContain('重复登记');
  });

  it('红例四：basis=telemetry 非白名单指标仍拒收（不做值相同即过的恒等校验）', () => {
    const dir = fixture({
      entries: [entry()],
      metrics: metricRow({ basis: 'telemetry', metric: 'maintenance_cost', evidence_cmd: 'node -e "1"', sample_rows: 49 }),
    });
    const r = run(dir, ['--metrics']);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('非白名单指标不得走遥测：maintenance_cost');
    expect(r.stdout).toMatch(/\[FAIL\] V9/);
  });

  it('红例五：白名单指标走 telemetry 但缺 evidence_cmd → FAIL（可复算条件不满足）', () => {
    const dir = fixture({
      entries: [entry()],
      metrics: metricRow({ basis: 'telemetry', evidence_cmd: '', sample_rows: 1 }),
    });
    const r = run(dir, ['--metrics']);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('白名单遥测指标仍须可复算');
    expect(r.stdout).toMatch(/\[FAIL\] V9/);
  });

  it('红例六：白名单指标走 telemetry 但 sample_rows=0 → FAIL（样本为零须回落「无观测」）', () => {
    const dir = fixture({
      entries: [entry()],
      metrics: metricRow({ basis: 'telemetry', evidence_cmd: 'node -e "1"', sample_rows: 0 }),
    });
    const r = run(dir, ['--metrics']);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('白名单遥测指标仍须可复算');
    expect(r.stdout).toMatch(/\[FAIL\] V9/);
  });

  it('绿例二：白名单 active_use 走 telemetry（evidence_cmd + sample_rows≥1）→ PASS 并打印复算宿主', () => {
    const dir = fixture({
      entries: [entry()],
      metrics: metricRow({
        id: 'M-T-1',
        basis: 'telemetry',
        value: '1',
        unit: 'runs',
        evidence_cmd: "node -e \"console.log('agent_runs=1')\"",
        sample_rows: 1,
      }),
    });
    const r = run(dir, ['--metrics']);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/\[PASS\] V9 .*telemetry 白名单 1 项/);
    expect(r.stdout).toContain('遥测复算一致 · active_use');
    expect(r.stdout).toContain('台账 1 = 实跑 1');
  });

  // R13-复评 · C5 收口：白名单遥测必须**真跑一次复算并与 value 对账**（不执行 = 纸面可复算）。
  it('红例八：遥测 value 虚标（命令实跑 1，台账写 999）→ FAIL 且点名实跑值', () => {
    const dir = fixture({
      entries: [entry()],
      metrics: metricRow({ metric: 'active_use', value: '999', basis: 'telemetry', evidence_cmd: 'node -e "console.log(1)"', sample_rows: 1 }),
    });
    const r = run(dir, ['--metrics']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/\[FAIL\] V9 .*复算对账不符/);
    expect(r.stdout).toContain('台账 value=999');
  });

  it('红例九：命令形态可执行但输出无数（node -e 打印文本）→ FAIL（复算拿不到数）', () => {
    const dir = fixture({
      entries: [entry()],
      metrics: metricRow({ metric: 'active_use', value: '1', basis: 'telemetry', evidence_cmd: 'node -e "console.log(\'no-number\')"', sample_rows: 1 }),
    });
    const r = run(dir, ['--metrics']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/\[FAIL\] V9/);
    expect(r.stdout).toContain('没有数字');
  });

  it('绿例：3 行合法 manual 登记（窗口 29 天 + 证据命令 + 样本行数）→ PASS', () => {
    const dir = fixture({
      entries: [entry()],
      metrics: [
        metricRow({ id: 'M-1', metric: 'active_use', value: '无观测', sample_rows: 49 }),
        metricRow({ id: 'M-2', metric: 'maintenance_cost', value: '无观测', sample_rows: 8 }),
        metricRow({ id: 'M-3', metric: 'external_users', value: '仅本人', sample_rows: 9 }),
      ].join('\n'),
    });
    const r = run(dir, ['--metrics']);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/\[PASS\] V9 .*3 行/);
  });
});
