/**
 * 文档引用可达性判据（R1-C2 / R1-C3 · v2.80.0）
 *
 * 诊断（阶段 0 对账 W1/W3）：
 *   v4 手册正文此前只在会话附件里；`RSI-REVIEW-LOG-NEW.md` 85 处「v4 第 K 轮」、
 *   `CAPABILITY-LEDGER.md` 13 处「v4 §8」、人格稿 4 处「配套手册」都在引用一本**仓库里不存在的书**。
 *   引用可追、载体缺失 → clone 拿不到执行协议；改章节/轮号后引用会静默失效且无人发现。
 *
 * 本判据做四件事：
 *   1) 真 spawn `scripts/check-doc-refs.mjs`，断言 8 项全 PASS 且扫描面非平凡（引用数 > 0，反假绿）；
 *   2) `--json` 读数自洽（ok === true、§ 引用 ≥ 10、轮号引用 ≥ 40）；
 *   3) **负例**：在临时目录造一份「删掉 §8 的手册 + 未指回手册的人格稿 + 引用 §99 的文档」，
 *      断言同一脚本 exit 1 —— 证明它是闸，不是恒绿打印；
 *   4) 入口与接线：`package.json` 有 `check:doc-refs`，`ci.yml` 真的调用它（没有入口 = 没开发）。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const script = path.join(repoRoot, 'scripts', 'check-doc-refs.mjs');
const PLAYBOOK = path.join(repoRoot, 'docs', 'agent', 'CODELENS-EVOLUTION-PLAYBOOK-v4.md');

const run = (args: string[], cwd = repoRoot) =>
  spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', timeout: 60_000 });

describe('check:doc-refs · 文档引用可达性', () => {
  it('仓库当前状态 9/9 PASS（v4 + v4.1 双载体），且扫描面非平凡', () => {
    const r = run([]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain('PASS：9/9');
    // 双载体闸：v4.1 字节钉死必须在闸内（远端窄闸并入，不许只查一份）
    expect(r.stdout).toContain('v4.1 手册字节与执行单一致');
    expect(r.stdout).not.toContain('[FAIL]');
    // 反假绿：扫到 0 条引用时脚本自身判 FAIL，这里再断言读数下限
    expect(r.stdout).toMatch(/v4 §N 引用 (\d+) 处/);
    const secCount = Number(/v4 §N 引用 (\d+) 处/.exec(r.stdout)![1]);
    const roundCount = Number(/v4 第 K 轮 引用 (\d+) 处/.exec(r.stdout)![1]);
    expect(secCount).toBeGreaterThanOrEqual(10);
    expect(roundCount).toBeGreaterThanOrEqual(40);
  });

  it('--json 读数自洽（ok=true / 全部 PASS）', () => {
    const r = run(['--json']);
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.ok).toBe(true);
    expect(out.secRefs).toBeGreaterThanOrEqual(10);
    expect(out.roundRefs).toBeGreaterThanOrEqual(40);
    expect(out.checks.every((c: { status: string }) => c.status !== 'FAIL')).toBe(true);
    // 精确项数：原 8 项 + R58 融合轮并入的 D0（v4.1 字节/链接）= 9，少一项即闸被削
    expect(out.checks.length).toBe(9);
    expect(out.checks.some((c: { check: string }) => c.check === 'D0')).toBe(true);
  });

  it('载体：手册在库、§0–§13 齐全、文首 meta 可读', () => {
    expect(existsSync(PLAYBOOK)).toBe(true);
    const body = readFileSync(PLAYBOOK, 'utf8');
    for (const n of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]) {
      expect(body).toMatch(new RegExp(`^##\\s+${n}\\.\\s+`, 'm'));
    }
    expect(body).toContain('<!-- codelens-playbook-meta');
    expect(body).toContain('round_offset: 20');
    // 人格稿是逐字节锁定的用户原件（server/tests/persona-codelens.test.ts 钉死 sha256），
    // 载体登记落在账本 §0；手册附录必须反指人格稿与四本下游
    const ledger = readFileSync(path.join(repoRoot, 'CAPABILITY-LEDGER.md'), 'utf8');
    expect(ledger).toContain('CODELENS-EVOLUTION-PLAYBOOK-v4');
    for (const f of ['PERSONA-CODELENS-V1.md', 'RSI-REVIEW-LOG-NEW.md', 'CAPABILITY-LEDGER.md', 'CODELENS-RUN-ISSUES.md']) {
      expect(body).toContain(f);
    }
  });

  it('负例：缺章节 + 孤儿 § 引用 + 账本未登记载体 → exit 1（是闸不是恒绿打印）', () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'docrefs-'));
    mkdirSync(path.join(tmp, 'docs', 'agent'), { recursive: true });
    const broken = [
      '# 假手册',
      '',
      '<!-- codelens-playbook-meta',
      'source_file: x.md',
      'source_sha256: deadbeef',
      'version: v4',
      'ingested_at: 2026-12-25',
      'ingested_by: test',
      'round_offset: 20',
      '-->',
      '',
      '## 0. 开工速查',
      '## 1. 背景与宪法',
      // 故意删掉 §2–§13
      '',
    ].join('\n');
    writeFileSync(path.join(tmp, 'docs', 'agent', 'CODELENS-EVOLUTION-PLAYBOOK-v4.md'), broken);
    writeFileSync(path.join(tmp, 'PERSONA-CODELENS-V1.md'), '# 人格稿（逐字节锁，不允许改它加链接）\n');
    writeFileSync(path.join(tmp, 'CAPABILITY-LEDGER.md'), '# 账本（故意不登记手册载体）\n');
    writeFileSync(path.join(tmp, 'RSI-REVIEW-LOG-NEW.md'), '## 轮 47 节（v4 第 27 轮）\n');
    writeFileSync(path.join(tmp, 'some-doc.md'), '见 v4 §99 与 v4 第 9 轮\n');

    const r = run([`--root=${tmp}`], tmp);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('缺章节');
    expect(r.stdout).toContain('§99');
    expect(r.stdout).toContain('账本未登记手册载体');
    // 轮号：v4 第 9 轮 ⇒ 轮 29，临时目录里没有该记录，也必须报出来
    expect(r.stdout).toContain('v4 第 9 轮');
  });

  it('负例：引用数为 0 时判 FAIL（防「扫不到就通过」）', () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'docrefs-empty-'));
    mkdirSync(path.join(tmp, 'docs', 'agent'), { recursive: true });
    const body = [
      '# 空手册',
      '<!-- codelens-playbook-meta',
      'source_file: x.md',
      'source_sha256: deadbeef',
      'version: v4',
      'ingested_at: 2026-12-25',
      'ingested_by: test',
      'round_offset: 20',
      '-->',
      ...Array.from({ length: 14 }, (_, i) => `## ${i}. 节 ${i}`),
    ].join('\n');
    writeFileSync(path.join(tmp, 'docs', 'agent', 'CODELENS-EVOLUTION-PLAYBOOK-v4.md'), body);
    writeFileSync(path.join(tmp, 'PERSONA-CODELENS-V1.md'), '# 人格稿\n');
    writeFileSync(path.join(tmp, 'CAPABILITY-LEDGER.md'), '见 CODELENS-EVOLUTION-PLAYBOOK-v4\n');
    writeFileSync(path.join(tmp, 'noise.md'), '本文件没有任何 v4 引用\n');

    const r = run([`--root=${tmp}`], tmp);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('未扫到任何 v4 §N 引用');
    expect(r.stdout).toContain('未扫到任何「v4 第 K 轮」引用');
  });

  it('入口与接线：npm script 存在且 CI static job 真的调用', () => {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    expect(pkg.scripts['check:doc-refs']).toBe('node scripts/check-doc-refs.mjs');
    const ci = readFileSync(path.join(repoRoot, '.github', 'workflows', 'ci.yml'), 'utf8');
    expect(ci).toContain('check:doc-refs');
  });
});
