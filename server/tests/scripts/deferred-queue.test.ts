/**
 * 到期日队列（只读派生）· C 阶段（N-C4 延伸）· attribution=human。
 *
 * 为什么要有它：44 条 deferred 分布在 7 个到期日，但台账行序按入库时间排（R6-C4@01-22 在第 10 行，
 * 排在 01-08 整块之前）——「排队」只活在脚本内存里。本文件把队列固化成 docs/review/deferred-queue.md，
 * 口径全部复用 scripts/lib/defect-liability.mjs（单一来源），不新增判定、不改台账历史行。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderQueue, QUEUE_PATH } from '../../../scripts/lib/deferred-queue.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const script = path.join(repoRoot, 'scripts', 'deferred-queue.mjs');

const row = (id: string, status: string, recheck: string | null) => ({
  id, status, recheck_date: recheck, deferred_since: status === 'deferred' ? '2026-12-25' : null,
});

describe('deferred-queue · 纯函数 renderQueue', () => {
  it('按到期日升序、同日按 id 稳定排序；fixed/open 不进队', () => {
    const rows = [row('R6-C4', 'deferred', '2027-01-22'), row('K-03', 'deferred', '2027-01-08'),
      row('K-04', 'deferred', '2027-01-08'), row('X-01', 'fixed', '2027-01-01'), row('O-01', 'open', '2027-01-01')];
    const out = renderQueue(rows).text;
    const order = out.split('\n').filter((l) => l.startsWith('| 2027-'));
    expect(order.length).toBe(2);
    expect(order[0]).toMatch(/^\| 2027-01-08 \| 2 \| K-03, K-04 \|/);
    expect(order[1]).toMatch(/^\| 2027-01-22 \| 1 \| R6-C4 \|/);
    expect(out).not.toContain('X-01');
    expect(out).not.toContain('O-01');
  });

  it('同一份输入复算两次逐字节一致（可复算）', () => {
    const rows = [row('B-02', 'deferred', '2027-01-13'), row('A-01', 'deferred', '2027-01-13')];
    expect(renderQueue(rows).text).toBe(renderQueue(rows).text);
    expect(renderQueue(rows).text).toContain('| 2027-01-13 | 2 | A-01, B-02 |');
  });
});

describe('deferred-queue · 仓内队列文件可核验', () => {
  it('docs/review/deferred-queue.md 存在且与台账复算逐字节一致（--check 退出码 0）', () => {
    const r = spawnSync(process.execPath, [script, '--check', '--today=2027-01-01'], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/44 条 \/ 7 个到期日/);
    expect(r.stdout).toContain('2027-01-08');
  });

  it('队列文件被手改后 --check FAIL（防长期分叉）', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'defq-'));
    try {
      mkdirSync(path.join(dir, 'docs', 'review'), { recursive: true });
      mkdirSync(path.join(dir, 'scripts', 'lib'), { recursive: true });
      writeFileSync(path.join(dir, 'scripts', 'lib', 'defect-liability.mjs'), readFileSync(path.join(repoRoot, 'scripts', 'lib', 'defect-liability.mjs')));
      writeFileSync(path.join(dir, 'scripts', 'lib', 'deferred-queue.mjs'), readFileSync(path.join(repoRoot, 'scripts', 'lib', 'deferred-queue.mjs')));
      writeFileSync(path.join(dir, 'scripts', 'lib', 'gate-root.mjs'), readFileSync(path.join(repoRoot, 'scripts', 'lib', 'gate-root.mjs')));
      writeFileSync(path.join(dir, 'scripts', 'deferred-queue.mjs'), readFileSync(script));
      writeFileSync(path.join(dir, 'docs', 'review', 'defects.jsonl'),
        [row('K-03', 'deferred', '2027-01-08'), row('R6-C4', 'deferred', '2027-01-22')].map((x) => JSON.stringify(x)).join('\n') + '\n');
      const w = spawnSync(process.execPath, [path.join(dir, 'scripts', 'deferred-queue.mjs'), '--write', '--today=2027-01-01'], { cwd: dir, encoding: 'utf8', timeout: 60_000 });
      expect(w.status, w.stdout + w.stderr).toBe(0);
      writeFileSync(path.join(dir, QUEUE_PATH), readFileSync(path.join(dir, QUEUE_PATH), 'utf8') + '| 2027-02-01 | 9 | 手改 |\n');
      const r = spawnSync(process.execPath, [path.join(dir, 'scripts', 'deferred-queue.mjs'), '--check', '--today=2027-01-01'], { cwd: dir, encoding: 'utf8', timeout: 60_000 });
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('[FAIL]');
      expect(r.stdout).toContain(QUEUE_PATH);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
