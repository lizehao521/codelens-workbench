/**
 * UNEXEC 阻塞-恢复条件账判据（R142-C1 · 重新进化第二轮阶段③ · attribution=human）。
 *
 * 为什么要有它：B→A→C 与阶段① 的 UNEXEC 散落在多份结论文档与主日志，缺「如何恢复、由谁恢复、
 * 用什么命令复检」的集中可追踪账。docs/review/blocked-register.md 为人工维护账本；本判据锁死
 * scripts/check-blocked-register.mjs 的判定：字段缺失 FAIL、重复 id FAIL、非法类型 FAIL、
 * 已恢复未复检悬空 FAIL、blocked 预填复检读数 FAIL、真实账本 --check PASS、承改样例 FAIL、
 * 同输入 --json 逐字节一致。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBlockedRegisterText, parseRegister, BLOCK_TYPES, REGISTER_PATH } from '../../../scripts/lib/blocked-register.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const script = path.join(repoRoot, 'scripts', 'check-blocked-register.mjs');

type Overrides = Record<string, string | null>;

function entry(id: string, over: Overrides = {}): string {
  const base: Record<string, string | null> = {
    阻塞类型: 'permission',
    关联单号: 'N-B2',
    '证据（真实读数）': 'GET /releases/tags/v2.88.8 → 404',
    恢复条件: '用户授权 push 且代理可达后创建 Release',
    复检命令: 'git push --dry-run origin main',
    责任方: '本人',
    状态: 'blocked',
    ...over,
  };
  const lines = Object.entries(base)
    .filter(([, v]) => v !== null)
    .map(([k, v]) => `- ${k}: ${v}`);
  return [`## ${id} · 样例 ${id}`, ...lines].join('\n');
}

const doc = (...blocks: string[]) => ['# 阻塞项登记', '', ...blocks.flatMap((b) => [b, ''])].join('\n');

describe('blocked-register · 纯函数判定（负向 + 正向）', () => {
  it('字段齐备且类型合法 → PASS；同输入判定结果稳定', () => {
    const text = doc(entry('BLK-01'), entry('BLK-02', { 阻塞类型: 'network' }));
    const r1 = checkBlockedRegisterText(text);
    const r2 = checkBlockedRegisterText(text);
    expect(r1.ok).toBe(true);
    expect(r1.total).toBe(2);
    expect(r1.problems).toEqual([]);
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2));
    expect(parseRegister(text).map((e) => e.id)).toEqual(['BLK-01', 'BLK-02']);
  });

  it('字段缺失 → FAIL，并点名缺的字段', () => {
    const r = checkBlockedRegisterText(doc(entry('BLK-01', { 恢复条件: null })));
    expect(r.ok).toBe(false);
    expect(r.problems.join(' ; ')).toContain('BLK-01 缺字段');
    expect(r.problems.join(' ; ')).toContain('恢复条件');
  });

  it('重复 id → FAIL', () => {
    const r = checkBlockedRegisterText(doc(entry('BLK-01'), entry('BLK-01')));
    expect(r.ok).toBe(false);
    expect(r.problems.join(' ; ')).toMatch(/id 重复：BLK-01（2 次）/);
  });

  it('非法阻塞类型 → FAIL（枚举外）', () => {
    const r = checkBlockedRegisterText(doc(entry('BLK-01', { 阻塞类型: 'unknown_kind' })));
    expect(r.ok).toBe(false);
    expect(r.problems.join(' ; ')).toContain('阻塞类型非法');
    expect(BLOCK_TYPES).toContain('target_missing');
  });

  it('已恢复但未复检 → 悬空 FAIL；补齐复检读数 + 日期 → PASS', () => {
    const dangling = checkBlockedRegisterText(doc(entry('BLK-01', { 状态: 'recovered' })));
    expect(dangling.ok).toBe(false);
    expect(dangling.problems.join(' ; ')).toContain('已恢复但未复检');
    const fixed = checkBlockedRegisterText(doc(entry('BLK-01', {
      状态: 'recovered', 复检读数: 'exit 0 · [PASS]', 复检日期: '2027-01-02',
    })));
    expect(fixed.ok).toBe(true);
  });

  it('blocked 却预填复检读数 → FAIL（不预填恢复结果）', () => {
    const r = checkBlockedRegisterText(doc(entry('BLK-01', { 复检读数: '[PASS]' })));
    expect(r.ok).toBe(false);
    expect(r.problems.join(' ; ')).toContain('预填复检读数');
  });

  it('空账本 → FAIL（反假绿：0 条不算通过）', () => {
    const r = checkBlockedRegisterText('# 阻塞项登记\n\n（暂无条目）\n');
    expect(r.ok).toBe(false);
    expect(r.total).toBe(0);
    expect(r.problems.join(' ; ')).toContain('空账本');
  });
});

describe('blocked-register · CLI 实查（真实账本 + 篡改样例 + 逐字节一致）', () => {
  it('真实账本 --check PASS（退出码 0）', () => {
    const r = spawnSync(process.execPath, [script, '--check'], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain('[PASS] blocked-register');
    // 账本真实增长：BLK-07、BLK-08 入账后 8 条（blocked 6 / recovered 2）；断言强度不变，仅联动期望计数
    expect(r.stdout).toMatch(/8 条 · 类型 .* blocked 6 \/ recovered 2/);
  });

  it('--json 同输入跑两次逐字节一致且 ok=true', () => {
    const a = spawnSync(process.execPath, [script, '--check', '--json'], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });
    const b = spawnSync(process.execPath, [script, '--check', '--json'], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });
    expect(a.status, a.stdout + a.stderr).toBe(0);
    expect(a.stdout).toBe(b.stdout);
    const data = JSON.parse(a.stdout) as { ok: boolean; total: number; problems: string[] };
    expect(data.ok).toBe(true);
    expect(data.total).toBe(8);
    expect(data.problems).toEqual([]);
  });

  it('篡改样例：合法 → PASS；拉掉恢复条件/重复 id → FAIL', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'blocked-reg-'));
    try {
      mkdirSync(path.join(dir, 'scripts', 'lib'), { recursive: true });
      mkdirSync(path.join(dir, 'docs', 'review'), { recursive: true });
      copyFileSync(path.join(repoRoot, 'scripts', 'lib', 'blocked-register.mjs'), path.join(dir, 'scripts', 'lib', 'blocked-register.mjs'));
      copyFileSync(path.join(repoRoot, 'scripts', 'lib', 'gate-root.mjs'), path.join(dir, 'scripts', 'lib', 'gate-root.mjs'));
      copyFileSync(script, path.join(dir, 'scripts', 'check-blocked-register.mjs'));
      const regPath = path.join(dir, REGISTER_PATH);
      writeFileSync(regPath, doc(entry('BLK-01')), 'utf8');
      const okRun = spawnSync(process.execPath, [path.join(dir, 'scripts', 'check-blocked-register.mjs'), '--check'], { cwd: dir, encoding: 'utf8', timeout: 60_000 });
      expect(okRun.status, okRun.stdout + okRun.stderr).toBe(0);
      writeFileSync(regPath, doc(entry('BLK-01', { 恢复条件: null }), entry('BLK-01')), 'utf8');
      const badRun = spawnSync(process.execPath, [path.join(dir, 'scripts', 'check-blocked-register.mjs'), '--check'], { cwd: dir, encoding: 'utf8', timeout: 60_000 });
      expect(badRun.status).toBe(1);
      expect(badRun.stdout).toContain('[FAIL] blocked-register');
      expect(badRun.stdout).toContain('缺字段');
      expect(badRun.stdout).toContain('id 重复');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('账本缺失 → UNEXEC（退出码 2，不冒充 PASS）', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'blocked-reg-miss-'));
    try {
      mkdirSync(path.join(dir, 'scripts', 'lib'), { recursive: true });
      copyFileSync(path.join(repoRoot, 'scripts', 'lib', 'blocked-register.mjs'), path.join(dir, 'scripts', 'lib', 'blocked-register.mjs'));
      copyFileSync(path.join(repoRoot, 'scripts', 'lib', 'gate-root.mjs'), path.join(dir, 'scripts', 'lib', 'gate-root.mjs'));
      copyFileSync(script, path.join(dir, 'scripts', 'check-blocked-register.mjs'));
      const r = spawnSync(process.execPath, [path.join(dir, 'scripts', 'check-blocked-register.mjs'), '--check'], { cwd: dir, encoding: 'utf8', timeout: 60_000 });
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('[UNEXEC]');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
