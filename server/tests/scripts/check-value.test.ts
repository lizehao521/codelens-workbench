/**
 * check:value（R10-C1 · v2.86.7 / 手册 v4.1）· 红例夹具 + 规则钉住。
 *
 * 为什么必须有这层测试：三问（谁用 / 用多少 / 不用会怎样）如果只写进手册，
 * 它和"曾经口头约定过"没有区别——上一轮 44 条缺陷全部只有"自用中"，就是没人能被问住的下场。
 * 范围口径：`<!-- value-check: since=R10-C1 -->` 起算（不用数字 floor——日志里有两套轮号，数字比较会误伤历史单）。
 * 本文件把闸搬进临时仓，钉住四种"改了就该红"：
 *   缺三问 → FAIL；替代成本=零却判立项（0 次 / 无观测两种写法）→ FAIL；新增单用豁免绕过 → FAIL；豁免到期 → FAIL。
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

/** 跑闸：cwd 下若有本闸副本则跑副本（ROOT 由脚本自身位置派生，跑副本才读得到夹具）。 */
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

const project = (over: Record<string, number> = {}) => ({
  window: { start: '2026-11-26', end: '2026-12-25' },
  recheck_date: '2027-01-25',
  source: 'fixture',
  freeze: false,
  metrics: {
    主动自用频次: { target: '≥8 次/30 天', value: '无观测', streak_fail: over.a ?? 1, action: '外循环产品线冻结' },
    维护成本: { target: '≤3 h/周', value: '未测', streak_fail: over.b ?? 1, action: '提「转方法论仓」议案' },
    外部使用方: { target: '≥1 或明确不做对外', value: '0（仅本人）', streak_fail: over.c ?? 1, action: '不再按产品路线投入' },
  },
});

/** 最小仓：闸副本 + gate-root + value-check.json + 带变更单的日志（floor=10 声明）。 */
function fixture(opts: { entries: unknown[]; ticket?: string; log?: string; noData?: boolean }) {
  const dir = mkdtempSync(join(os.tmpdir(), 'value-check-'));
  mkdirSync(join(dir, 'scripts', 'lib'), { recursive: true });
  mkdirSync(join(dir, 'docs', 'review'), { recursive: true });
  copyFileSync(script, join(dir, 'scripts', 'check-value.mjs'));
  copyFileSync(path.join(repoRoot, 'scripts', 'lib', 'gate-root.mjs'), join(dir, 'scripts', 'lib', 'gate-root.mjs'));
  copyFileSync(path.join(repoRoot, 'scripts', 'lib', 'value-metrics.mjs'), join(dir, 'scripts', 'lib', 'value-metrics.mjs'));
  // H8（D2 第三轮）：V9 复算器同批新增，夹具漏拷会让 15 个旧用例 ERR_MODULE_NOT_FOUND —— 回归面必须完整。
  copyFileSync(path.join(repoRoot, 'scripts', 'lib', 'value-recompute.mjs'), join(dir, 'scripts', 'lib', 'value-recompute.mjs'));
  copyFileSync(path.join(repoRoot, 'scripts', 'lib', 'value-facts.mjs'), join(dir, 'scripts', 'lib', 'value-facts.mjs'));
  const enumSrc = path.join(repoRoot, 'docs', 'review', 'type-enum.json');
  if (existsSync(enumSrc)) copyFileSync(enumSrc, join(dir, 'docs', 'review', 'type-enum.json'));
  const ticket =
    opts.ticket ??
    '- **R10-C1｜增强｜需求#用户**：v4.1 文档补丁；判据= check:value 5 项；闸门= 不新增不放宽；账本= 实体账本不动';
  writeFileSync(
    join(dir, 'RSI-REVIEW-LOG-NEW.md'),
    opts.log ?? `# 日志\n\n<!-- value-check: since=R10-C1 -->\n\n${ticket}\n`,
  );
  if (!opts.noData)
    writeFileSync(
      join(dir, 'docs', 'review', 'value-check.json'),
      JSON.stringify({ since: 'R10-C1', project: project(), entries: opts.entries }, null, 2),
    );
  return dir;
}

describe('check:value', () => {
  it('三问齐备 + 判定自洽 → PASS（V5/V9 为 INFO/SKIP 不计分）', () => {
    const dir = fixture({ entries: [entry()] });
    const r = run(dir);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/\[PASS\] V2 since=R10-C1 起的 1 张变更单两套三问齐备/);
    expect(r.stdout).toMatch(/PASS：\d+\/\d+/);
  });

  it('红例一：新增变更单缺三问条目 → V2 FAIL', () => {
    const dir = fixture({ entries: [] });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/\[FAIL\] V2 .*缺 §0\.5 三问/);
    expect(r.stdout).toContain('R10-C1');
  });

  it('红例二：替代成本=零 且 30 天调用 0 次却判「立项」→ V3 FAIL', () => {
    const dir = fixture({ entries: [entry({ alt_cost: '零', calls_30d: 0 })] });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/\[FAIL\] V3 \d+ 条判定与三问自相矛盾/);
    expect(r.stdout).toContain('替代成本=零');
    expect(r.stdout).toContain('立项');
  });

  it('红例三：替代成本=零 且「无观测」却判「立项」→ V3 FAIL（无观测不等于有人用）', () => {
    const dir = fixture({ entries: [entry({ alt_cost: '零', calls_30d: '无观测' })] });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/\[FAIL\] V3 \d+ 条判定与三问自相矛盾/);
    expect(r.stdout).toContain('替代成本=零');
    expect(r.stdout).toContain('无观测');
  });

  it('红例四：新增单（轮 ≥ floor）用豁免绕过 → V2 + V4 FAIL', () => {
    const dir = fixture({
      entries: [entry({ exempt: true, exempt_reason: '本轮不涉及价值面所以先豁免一下吧', alt_cost: '零' })],
    });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/\[FAIL\] V2 .*豁免绕过/);
    expect(r.stdout).toContain('不得豁免');
    expect(r.stdout).toMatch(/\[FAIL\] V4 \d+ 处豁免违规/);
  });

  it('红例五：豁免到期未复核 → V4 FAIL（到期即收）', () => {
    const dir = fixture({
      entries: [
        entry(),
        entry({
          id: 'legacy-1',
          round: 9,
          type: '治理',
          alt_cost: '未评',
          verdict: '未评',
          exempt: true,
          exempt_reason: '存量不回溯，登记豁免待到期复核',
          recheck_date: '1999-01-01',
        }),
      ],
    });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('到期未复核');
    expect(r.stdout).toMatch(/\[FAIL\] V4 \d+ 处豁免违规/);
  });

  it('红例六：新增单缺「判据=/闸门=/账本=」三问 → V2 FAIL（补 F3 因轮号 floor 未覆盖的缺口）', () => {
    const dir = fixture({ entries: [entry()], ticket: '- **R10-C1｜增强｜需求#用户**：只写了标题，没写三问' });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('缺「判据= / 闸门= / 账本=」三问');
  });

  it('红例七：自报矛盾（私人自用 但 who_uses=外部方）→ V3 FAIL', () => {
    const dir = fixture({ entries: [entry({ verdict: '私人自用', who_uses: '外部方:某团队' })] });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('自报矛盾');
    expect(r.stdout).toMatch(/\[FAIL\] V3 \d+ 条判定与三问自相矛盾/);
  });

  it('数据面缺失 → V1 FAIL（三问不能只写在手册里）', () => {
    const dir = fixture({ entries: [], noData: true });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/\[FAIL\] V1 数据面不存在/);
  });

  it('--project：三指标照实输出，连续两窗口不达标 → 标「已触发」且不影响退出码', () => {
    const dir = fixture({ entries: [entry()] });
    const d = JSON.parse(String(spawnSync('cat', [join(dir, 'docs', 'review', 'value-check.json')], { encoding: 'utf8' }).stdout));
    d.project = project({ a: 2 });
    writeFileSync(join(dir, 'docs', 'review', 'value-check.json'), JSON.stringify(d, null, 2));
    const r = run(dir, ['--project']);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain('§13.1 项目级读数');
    expect(r.stdout).toContain('主动自用频次');
    expect(r.stdout).toContain('已触发');
    expect(r.stdout).toContain('无观测');
  });

  it('仓库现状：真仓 check:value 全绿（floor 之后的新增单都已落条）', () => {
    const r = spawnSync(process.execPath, [script], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });
    expect(r.status, r.stdout + r.stderr).toBe(0);
  });

  // ── R12-2：V6 类型枚举一致 / V7 对外面一致 / V8 三查指针可解析 ──

  it('V6 红例一：since 后新增单 type 不在枚举表 → V6 FAIL', () => {
    const dir = fixture({ entries: [entry({ type: '重构X' })] });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/\[FAIL\] V6 .*类型不在枚举表/);
    expect(r.stdout).toContain('重构X');
  });

  it('V6 红例二：历史存量 type 不在清单 → 只 WARN + 违规条数，不打红（存量不回溯）', () => {
    const dir = fixture({
      entries: [
        entry(),
        entry({
          id: 'legacy-1',
          round: 9,
          type: '飞书集成',
          alt_cost: '未评',
          verdict: '未评',
          exempt: true,
          exempt_reason: '存量不回溯：类型词属历史台账，不在本闸枚举清单内，到期复核时再归一',
          recheck_date: '2027-01-25',
        }),
      ],
    });
    const r = run(dir);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/\[WARN\] V6 .*历史存量 1 条/);
    expect(r.stdout).not.toMatch(/\[FAIL\] V6/);
  });

  it('V7 红例：外部使用方挂在「治理」类条目上 → 对外面自相矛盾 FAIL', () => {
    const dir = fixture({ entries: [entry({ who_uses: '外部方:某团队', type: '治理' })] });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/\[FAIL\] V7 .*对外面/);
    expect(r.stdout).toContain('外部方:某团队');
  });

  it('V8 红例：三查指针文件不存在 → V8 FAIL（指针指向空气不得判「自用中」成立）', () => {
    const dir = fixture({ entries: [entry({ source_doc: 'docs/review/does-not-exist.md' })] });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/\[FAIL\] V8/);
    expect(r.stdout).toContain('指针文件不存在');
    expect(r.stdout).toContain('does-not-exist.md');
  });

  it('V8 红例：指针行号超出文件实际行数 → V8 FAIL', () => {
    const dir = fixture({ entries: [entry({ source_doc: 'docs/review/value-check.json', source_line: 9999 })] });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/\[FAIL\] V8/);
    expect(r.stdout).toContain('行号 9999 超出');
  });
});
