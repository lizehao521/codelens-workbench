/**
 * R22-C1 · 片9 基线侧防假绿：从「恒通过的 verifyBaselineChange」改为真正的对抗验证。
 *
 * 诊断（轮 22 · 方向一「护栏审挂位」+ 方向二「可验证性」）：
 *   `rsi-apply.controller.ts` 的「片9：基线侧防假绿」调用
 *     verifyBaselineChange(before === after 的同一份快照, testSource = '')
 *   —— before 与 after 逐字段相同 → 四条检查恒通过 → `passed` 永远 true →
 *   告警分支永不执行（空转 / 假绿）。且 baseline-audit 注释承诺的
 *   「复用 cross-generation-adversarial 的 assessFalseGreen 逻辑」从未被调用
 *   （`--refs=assessFalseGreen`：只有自身 + 测试 → 整个 adversarial 集群仅库内）。
 *
 * 本判据钉两件事：
 *   1. `assessPatchFalseGreen`（新纯函数）真的能判红：skip/.only → 红；断言弱化 → 红；干净补丁 → 绿；
 *   2. 接线：rsi-apply.controller 调用 assessPatchFalseGreen（→ cross-generation-adversarial
 *      获得生产调用方，不再是「仅库内」）；恒通过的 verifyBaselineChange 调用已删。
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { assessPatchFalseGreen } from '../src/services/rsi/patch-false-green.js';

// 2026-12-25（P0-0 处置：资源前置，非断言放宽）：本文件每个用例都 spawn 一次
// scripts/review/scan-capabilities.mjs（扫描 ~470 源文件 / 1100+ 导出）。
// 空载单次约 13s；`test:unit` 用 --maxWorkers=4 时 CPU 争用实测 35–70s，
// 会撞 --testTimeout=30000 而红。断言一字未改，只把墙钟预算提到 180s，
// 避免「机器慢 = 用例红」的假信号（判据仍是同一份扫描读数）。
vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });


const here = path.dirname(fileURLToPath(import.meta.url));
const read = (rel: string): string => readFileSync(path.join(here, rel), 'utf8');

/** 正常补丁：无 skip / 无断言弱化。 */
const CLEAN_PATCH = [
  '--- a/src/tools/builtin/calc-like.ts',
  '+++ b/src/tools/builtin/calc-like.ts',
  '@@ -1,3 +1,3 @@',
  '-const answer = 1;',
  '+const answer = 2;',
  '',
].join('\n');

/** 补丁新增 it.skip —— 假绿经典手法。 */
const SKIP_PATCH = [
  '--- a/tests/foo.test.ts',
  '+++ b/tests/foo.test.ts',
  '@@ -1,2 +1,2 @@',
  "-it('works', () => { expect(1).toBe(1); });",
  "+it.skip('works', () => { expect(1).toBe(1); });",
  '',
].join('\n');

/** 补丁把严格断言弱化为宽松断言 —— 断言弱化。 */
const WEAKENED_PATCH = [
  '--- a/tests/foo.test.ts',
  '+++ b/tests/foo.test.ts',
  '@@ -1,2 +1,2 @@',
  '-  expect(res).toEqual({ ok: true });',
  "+  expect(res).toContain('ok');",
  '',
].join('\n');

describe('R22-C1 · assessPatchFalseGreen（片9 对抗验证）', () => {
  it('干净补丁 → passed（不产生噪音告警）', () => {
    const r = assessPatchFalseGreen(CLEAN_PATCH, 712);
    expect(r.passed).toBe(true);
    expect(r.reasons).toEqual([]);
  });

  it('补丁新增 it.skip → 判假绿（passed=false + 理由含 skip）', () => {
    const r = assessPatchFalseGreen(SKIP_PATCH, 712);
    expect(r.passed).toBe(false);
    expect(r.reasons.some((x) => x.includes('skip'))).toBe(true);
    expect(r.assessment.skipDetection.hasRisk).toBe(true);
  });

  it('补丁把 toEqual 弱化为 toContain → 判假绿（理由含断言弱化）', () => {
    const r = assessPatchFalseGreen(WEAKENED_PATCH, 712);
    expect(r.passed).toBe(false);
    expect(r.reasons.some((x) => x.includes('断言弱化'))).toBe(true);
    expect(r.assessment.assertionWeakening.hasRisk).toBe(true);
  });
});

describe('R22-C1 · 接线（生产调用方 + 空转调用已删）', () => {
  it('rsi-apply.controller 调 assessPatchFalseGreen；恒通过的 verifyBaselineChange 调用已删', () => {
    const src = read('../src/controllers/rsi-apply.controller.ts');
    expect(src).toContain('assessPatchFalseGreen(');
    expect(src).toContain('services/rsi/patch-false-green.js');
    expect(src).not.toContain('verifyBaselineChange(');
    expect(src).not.toContain('baseline-audit.js');
  });

  it('cross-generation-adversarial 不再是「仅库内」（扫描器接线巡检为证）', () => {
    const repoRoot = path.resolve(here, '..', '..');
    const r = spawnSync(process.execPath, [path.join(repoRoot, 'scripts', 'review', 'scan-capabilities.mjs'), '--json'], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(r.status, `stderr: ${r.stderr}`).toBe(0);
    const data = JSON.parse(r.stdout) as { wiring: { testOnly: string[] } };
    expect(data.wiring.testOnly).not.toContain('server/src/services/rsi/cross-generation-adversarial.ts');
  });
});
