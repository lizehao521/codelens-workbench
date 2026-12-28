/**
 * R100-C3（轮 103）· active_use 双载体口径一致判据。
 * 病灶：metrics-log.jsonl 的 active_use 登记 value='1'（单位 runs），而
 * value-check.json project.metrics['主动自用频次'].value='无观测'，且台账 note 自述「窗口内真实自用次数 = 0」。
 * 同窗口同一指标两处给出不同读数。目标口径：manual 登记的 value 必须等于项目段「主动自用频次」value；
 * 项目段为「无观测 / 未测」时 manual 也不得填具体数值；反向探针保证改项目段单面不一致也会红。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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

const row = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    id: 'M-1',
    metric: 'active_use',
    window_start: '2026-11-26',
    window_end: '2026-12-25',
    value: '无观测',
    unit: 'runs',
    basis: 'manual',
    evidence_cmd: 'git log -1 --oneline',
    sample_rows: 1,
    registrant: '本人',
    at: '2026-12-26',
    ...over,
  });

function fixture(opts: { logValue: string; projValue: string }) {
  const dir = mkdtempSync(join(os.tmpdir(), 'value-active-cons-'));
  mkdirSync(join(dir, 'scripts', 'lib'), { recursive: true });
  mkdirSync(join(dir, 'docs', 'review'), { recursive: true });
  for (const f of ['check-value.mjs']) copyFileSync(path.join(repoRoot, 'scripts', f), join(dir, 'scripts', f));
  for (const lib of ['gate-root.mjs', 'value-metrics.mjs', 'value-recompute.mjs', 'value-facts.mjs'])
    copyFileSync(path.join(repoRoot, 'scripts', 'lib', lib), join(dir, 'scripts', 'lib', lib));
  const enumSrc = path.join(repoRoot, 'docs', 'review', 'type-enum.json');
  if (existsSync(enumSrc)) copyFileSync(enumSrc, join(dir, 'docs', 'review', 'type-enum.json'));
  writeFileSync(
    join(dir, 'RSI-REVIEW-LOG-NEW.md'),
    '# 日志\n\n<!-- value-check: since=R10-C1 -->\n\n- **R10-C1｜增强｜需求#用户**：x；判据= a；闸门= b；账本= c\n',
  );
  writeFileSync(
    join(dir, 'docs', 'review', 'value-check.json'),
    JSON.stringify(
      {
        since: 'R10-C1',
        project: {
          window: { start: '2026-11-26', end: '2026-12-25' },
          recheck_date: '2027-01-25',
          freeze: false,
          metrics: {
            主动自用频次: { target: '≥8 次', value: opts.projValue, streak_fail: 1, action: 'x' },
            维护成本: { target: '≤3h', value: '未测', streak_fail: 1, action: 'y' },
            外部使用方: { target: '≥1', value: '0', streak_fail: 1, action: 'z' },
          },
        },
        entries: [
          {
            id: 'R10-C1',
            round: 10,
            type: '增强',
            who_uses: '本人',
            calls_30d: '无观测',
            alt_cost: '高',
            verdict: '立项',
            recheck_date: '2027-01-25',
            exempt: false,
          },
        ],
      },
      null,
      2,
    ),
  );
  writeFileSync(join(dir, 'docs', 'review', 'metrics-log.jsonl'), opts.logValue ? `${opts.logValue}\n` : '');
  return dir;
}

describe('R100-C3 · active_use 双载体口径一致', () => {
  it('红例一：manual value=1 而项目段=无观测 → V9 FAIL 并点名口径矛盾', () => {
    const r = run(fixture({ logValue: row({ value: '1' }), projValue: '无观测' }), ['--metrics']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/\[FAIL\] V9/);
    expect(r.stdout).toContain('口径矛盾');
  });

  it('红例二（反向探针）：项目段改成 3 而 manual 仍为无观测 → V9 FAIL', () => {
    const r = run(fixture({ logValue: row({ value: '无观测' }), projValue: '3' }), ['--metrics']);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('口径矛盾');
  });

  it('绿例：两载体同为无观测 → exit 0 且 V9 PASS', () => {
    const r = run(fixture({ logValue: row({ value: '无观测' }), projValue: '无观测' }), ['--metrics']);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/\[PASS\] V9/);
  });

  it('绿例（真仓）：真仓两载体 active_use 读数一致且 --metrics 全绿', () => {
    const logRows = readFileSync(path.join(repoRoot, 'docs', 'review', 'metrics-log.jsonl'), 'utf8')
      .split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const vc = JSON.parse(readFileSync(path.join(repoRoot, 'docs', 'review', 'value-check.json'), 'utf8'));
    const active = logRows.find((x: { metric: string }) => x.metric === 'active_use');
    expect(String(active.value)).toBe(String(vc.project.metrics['主动自用频次'].value));
    const r = run(repoRoot, ['--metrics']);
    expect(r.status, r.stdout + r.stderr).toBe(0);
  });
});
