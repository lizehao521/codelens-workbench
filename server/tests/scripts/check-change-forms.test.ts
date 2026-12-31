/**
 * 变更单表单闸判据（R5-C1/C2 · v2.82.0）
 *
 * 诊断（阶段 0 对账 W3 §②）：v4 五道硬闸里 A1/A2/A5 三道只有文字约束、没有机器兜底；
 * 且 §3 的「需求池（搁置）」段落从未落地（只有「登记（不立项）」），缺「为什么搁置 / 缺哪段回路」。
 *
 * 本判据钉住 `scripts/check-change-forms.mjs` 的 F1–F4，并用负例证明它真是闸而不是装饰：
 *   F1 需求池五列 + 非空（空表 = 没落地）｜F2 七列对账表（含自用状态）｜F3 三问（按 floor 声明）｜F4 判据先行配对（需 git base）
 * F5/F6/F7（R12-1 扩口径）的用例见 check-change-forms-f57.test.ts（行数棘轮拆分）。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeTicketId } from '../../../scripts/lib/value-facts.mjs';
import { spawnGateSync } from '../helpers/spawn-retry.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const script = path.join(repoRoot, 'scripts', 'check-change-forms.mjs');

// 单次子进程 timeout 45s；负载态 status=null 时由 spawnGateSync 按 2 倍 timeout 重试（R135-C1）。
const RUN_TIMEOUT = 45_000;
// 用例上限须覆盖「多次 spawn 首跑 + 重试」的最坏路径，避免 vitest 60s 全局超时误杀。
const TEST_TIMEOUT = 240_000;
const run = (args: string[], cwd = repoRoot) =>
  spawnGateSync(process.execPath, [script, ...args], { cwd, timeoutMs: RUN_TIMEOUT });

const FIVE = '| 需求 | 为什么搁置 | 缺哪段回路 | 登记轮次 | 状态 |\n| --- | --- | --- | --- | --- |\n';
const ROW5 = '| a | b | c | R5 | 搁置 |\n';
const SEVEN = '| 编号 | 所属轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |\n| --- | --- | --- | --- | --- | --- | --- |\n';
const ROW7 = '| R1-C1 | 1 | 增强 | 未接线 | 加闸 | 自用中（验用） | 绿 |\n';

const mkRoot = (log: string, extra: Record<string, string> = {}) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'ccf-'));
  writeFileSync(path.join(root, 'RSI-REVIEW-LOG-NEW.md'), log, 'utf8');
  mkdirSync(path.join(root, 'docs', 'agent'), { recursive: true });
  for (const [rel, body] of Object.entries(extra)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), body, 'utf8');
  }
  return root;
};

describe('check:change-forms · 变更单表单', () => {
  it('仓库当前全 PASS（需求池非空 + 七列对账表存在）', () => {
    const r = run([]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain('F1 需求池表头五列齐');
    expect(r.stdout).toMatch(/F1 需求池 \d+ 条/);
    expect(r.stdout).toMatch(/F2 七列对账表 \d+ 张/);
    // 反假绿：真实仓库里需求池必须有 ≥3 条，否则"五列齐"可能只是个空壳
    const n = Number(/F1 需求池 (\d+) 条/.exec(r.stdout)?.[1] ?? 0);
    expect(n).toBeGreaterThanOrEqual(3);
  }, TEST_TIMEOUT);

  it('F1 负例：没有「## 需求池（搁置）」段 → exit 1', () => {
    const root = mkRoot(`# log\n\n${SEVEN}${ROW7}`);
    const r = run([`--root=${root}`]);
    expect(r.status, r.stdout).toBe(1);
    expect(r.stdout).toContain('缺「## 需求池（搁置）」段');
  }, TEST_TIMEOUT);

  it('F1 负例：需求池是空表 / 缺「缺哪段回路」列 → exit 1（空壳不算落地）', () => {
    const emptyPool = `# log\n\n## 需求池（搁置）\n\n${FIVE}\n${SEVEN}${ROW7}`;
    const r1 = run([`--root=${mkRoot(emptyPool)}`]);
    expect(r1.status, r1.stdout).toBe(1);
    expect(r1.stdout).toContain('需求池表为空');

    const noCol = `# log\n\n## 需求池（搁置）\n\n| 需求 | 为什么搁置 | 登记轮次 | 状态 |\n| --- | --- | --- | --- |\n| a | b | R5 | 搁置 |\n\n${SEVEN}${ROW7}`;
    const r2 = run([`--root=${mkRoot(noCol)}`]);
    expect(r2.status, r2.stdout).toBe(1);
    expect(r2.stdout).toContain('缺列：缺哪段回路');
  }, TEST_TIMEOUT);

  it('F2 负例：七列对账表某行只有 6 列 → exit 1', () => {
    const log = `# log\n\n## 需求池（搁置）\n\n${FIVE}${ROW5}\n${SEVEN}${ROW7}| R1-C2 | 1 | 增强 | 未接线 | 加闸 | 自用中 |\n`;
    const r = run([`--root=${mkRoot(log)}`]);
    expect(r.status, r.stdout).toBe(1);
    expect(r.stdout).toContain('行对账表不是 7 列');
  }, TEST_TIMEOUT);

  it('F3：R99-9（无 -C 写法）缺三问 → 认出并 FAIL；R99-C9 补齐 → PASS；两种写法归一等价', () => {
    // 等价性：`R99-9` ≡ `R99-C9`（全仓唯一 id 正则在 value-facts.mjs）
    expect(normalizeTicketId('R99-9')).toBe(normalizeTicketId('R99-C9'));

    const head = `# log\n\n${SEVEN}${ROW7}\n## 需求池（搁置）\n\n${FIVE}${ROW5}`;
    // 无 -C 写法的单据必须被 F3 看见（旧正则只认 `-C\d+`，这类单两张闸都漏）
    const bad = `${head}\n<!-- change-forms: since=R99-9 -->\n\n- **R99-9｜治理｜x**：只写了标题，没写三问。回滚点= v2.88.0\n`;
    const r1 = run([`--root=${mkRoot(bad)}`]);
    expect(r1.status, r1.stdout).toBe(1);
    expect(r1.stdout).toContain('R99-9');
    expect(r1.stdout).toContain('缺「判据= / 闸门= / 账本=」三问');

    // 带 C 写法补齐三问 → PASS；加粗写法同样纳入
    const good = `${head}\n<!-- change-forms: since=R99-C9 -->\n\n- **R99-C9｜治理｜x**：判据=\`x.test.ts\`；闸门=check:change-forms；账本=§5 段；回滚点= v2.88.0\n`;
    const r2 = run([`--root=${mkRoot(good)}`]);
    expect(r2.status, r2.stdout).toBe(0);
    expect(r2.stdout).toContain('三问齐备');

    // 0 张必须如实 SKIP，不许冒充 PASS（反假绿）
    const noTickets = `${head}\n<!-- change-forms: since=R99-9 -->\n`;
    const r4 = run([`--root=${mkRoot(noTickets)}`]);
    expect(r4.status, r4.stdout).toBe(0);
    expect(r4.stdout).toContain('三问闸未生效');
  }, TEST_TIMEOUT);

  it('F3：--base 通道按日志 diff 新增行认单；R99-9 新增行缺三问 → FAIL', () => {
    const root = mkRoot(`# log\n\n${SEVEN}${ROW7}\n## 需求池（搁置）\n\n${FIVE}${ROW5}`);
    const git = (args: string[]) =>
      spawnSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
    expect(git(['init', '-q', '-b', 'main']).status, 'git init 不可用则本判据无意义').toBe(0);
    writeFileSync(path.join(root, 'README.md'), 'x\n');
    git(['add', '-A']);
    expect(git(['commit', '-qm', 'base']).status).toBe(0);
    const base = git(['rev-parse', 'HEAD']).stdout.trim();

    writeFileSync(path.join(root, 'RSI-REVIEW-LOG-NEW.md'),
      `# log\n\n${SEVEN}${ROW7}\n## 需求池（搁置）\n\n${FIVE}${ROW5}\n\n- **R99-9｜治理｜x**：新增行，没写三问。回滚点= v2.88.0\n`);
    git(['add', '-A']);
    git(['commit', '-qm', 'ticket']);
    const r = run([`--root=${root}`, `--base=${base}`]);
    expect(r.status, r.stdout).toBe(1);
    expect(r.stdout).toContain('R99-9');
    expect(r.stdout).toContain('缺「判据= / 闸门= / 账本=」三问');
  }, TEST_TIMEOUT);

  it('F4：判据先行 —— src 改动无同批测试 → exit 1；带测试或登记豁免 → PASS', () => {
    const root = mkRoot(`# log\n\n${SEVEN}${ROW7}\n## 需求池（搁置）\n\n${FIVE}${ROW5}`);
    const git = (args: string[]) =>
      spawnSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
    expect(git(['init', '-q', '-b', 'main']).status, 'git init 不可用则本判据无意义').toBe(0);
    writeFileSync(path.join(root, 'README.md'), 'x\n');
    git(['add', '-A']);
    expect(git(['commit', '-qm', 'base']).status).toBe(0);
    const base = git(['rev-parse', 'HEAD']).stdout.trim();

    mkdirSync(path.join(root, 'server', 'src'), { recursive: true });
    writeFileSync(path.join(root, 'server', 'src', 'a.ts'), 'export const a = 1;\n');
    git(['add', '-A']);
    git(['commit', '-qm', 'src only']);
    const r1 = run([`--root=${root}`, `--base=${base}`]);
    expect(r1.status, r1.stdout).toBe(1);
    expect(r1.stdout).toContain('判据先行');

    mkdirSync(path.join(root, 'server', 'tests'), { recursive: true });
    writeFileSync(path.join(root, 'server', 'tests', 'a.test.ts'), 'it("x",()=>{});\n');
    git(['add', '-A']);
    git(['commit', '-qm', 'with test']);
    const r2 = run([`--root=${root}`, `--base=${base}`]);
    expect(r2.status, r2.stdout).toBe(0);
    expect(r2.stdout).toContain('判据先行：');

    // 跨包顶包：client/tests 的测试不能替 server/src 的改动背书
    const crossRoot = mkRoot(`# log\n\n${SEVEN}${ROW7}\n## 需求池（搁置）\n\n${FIVE}${ROW5}`);
    const g2 = (args: string[]) =>
      spawnSync('git', args, { cwd: crossRoot, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
    g2(['init', '-q', '-b', 'main']);
    writeFileSync(path.join(crossRoot, 'README.md'), 'y\n');
    g2(['add', '-A']);
    g2(['commit', '-qm', 'base']);
    const base2 = g2(['rev-parse', 'HEAD']).stdout.trim();
    mkdirSync(path.join(crossRoot, 'server', 'src'), { recursive: true });
    mkdirSync(path.join(crossRoot, 'client', 'tests'), { recursive: true });
    writeFileSync(path.join(crossRoot, 'server', 'src', 'b.ts'), 'export const b = 1;\n');
    writeFileSync(path.join(crossRoot, 'client', 'tests', 'b.test.ts'), 'it("y",()=>{});\n');
    g2(['add', '-A']);
    g2(['commit', '-qm', 'cross pkg']);
    const r5 = run([`--root=${crossRoot}`, `--base=${base2}`]);
    expect(r5.status, r5.stdout).toBe(1);
    expect(r5.stdout).toContain('本包内没有同批测试变更');

    // 豁免通道：删掉测试、改为登记豁免（含 reason + review_by）→ 仍 PASS
    const r3 = run([`--root=${root}`, `--base=${git(['rev-parse', 'HEAD~1']).stdout.trim()}`]);
    expect(r3.status, r3.stdout).toBe(0);
    writeFileSync(
      path.join(root, 'docs', 'agent', 'judgment-exemptions.json'),
      JSON.stringify({ exemptions: [{ path: 'server/tests/a.test.ts', reason: '纯类型重命名', review_by: '2027-01-24' }] }),
    );
    // 反例：豁免缺 reason → FAIL
    writeFileSync(path.join(root, 'docs', 'agent', 'judgment-exemptions.json'), JSON.stringify({ exemptions: [{ path: 'x' }] }));
    const r4 = run([`--root=${root}`, `--base=${git(['rev-parse', 'HEAD~1']).stdout.trim()}`]);
    expect(r4.status, r4.stdout).toBe(1);
    expect(r4.stdout).toContain('条豁免不合规');

    // 豁免 reason 太短（"x"）同样 FAIL —— 豁免必须可复核
    writeFileSync(path.join(root, 'docs', 'agent', 'judgment-exemptions.json'), JSON.stringify({ exemptions: [{ path: 'server/src/a.ts', reason: 'x', review_by: '2027-01-24' }] }));
    const r5b = run([`--root=${root}`, `--base=${git(['rev-parse', 'HEAD~1']).stdout.trim()}`]);
    expect(r5b.status, r5b.stdout).toBe(1);
    expect(r5b.stdout).toContain('条豁免不合规');
  }, 360_000);
});
