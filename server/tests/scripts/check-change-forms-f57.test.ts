/**
 * 变更单表单闸 · R12-1 扩口径判据（F5 回滚点 / F6 重构停止条件 / F7 符号命中）。
 *
 * 与 check-change-forms.test.ts（F1–F4）拆分的理由：行数棘轮 ≤300 行；F5/F6/F7 判定纯函数
 * 在 `scripts/lib/change-forms-asserts.mjs`，本文件只钉闸的红例与绿例。
 *
 * 夹具口径：闸副本 + lib 副本都 copy 进临时仓（ROOT 由脚本自身位置派生，否则夹具永远跑真仓、永假绿）。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnGateSync } from '../helpers/spawn-retry.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const GATE = path.join(repoRoot, 'scripts', 'check-change-forms.mjs');
const GATE_ROOT_LIB = path.join(repoRoot, 'scripts', 'lib', 'gate-root.mjs');
const ASSERT_LIB = path.join(repoRoot, 'scripts', 'lib', 'change-forms-asserts.mjs');
const FACTS_LIB = path.join(repoRoot, 'scripts', 'lib', 'value-facts.mjs');
const RUN_TIMEOUT = 45_000;
const TEST_TIMEOUT = 240_000;

const SEVEN = '| 编号 | 所属轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |\n| --- | --- | --- | --- | --- | --- | --- |\n';
const ROW7 = '| R1-C1 | 1 | 增强 | 未接线 | 加闸 | 自用中（验用） | 绿 |\n';
const FIVE = '| 需求 | 为什么搁置 | 缺哪段回路 | 登记轮次 | 状态 |\n| --- | --- | --- | --- | --- | --- |\n';
const ROW5 = '| a | b | c | R5 | 搁置 |\n';

const runIn = (dir: string, args: string[] = []) => {
  return spawnGateSync(process.execPath, [path.join(dir, 'scripts', 'check-change-forms.mjs'), ...args], {
    cwd: dir,
    timeoutMs: RUN_TIMEOUT,
  });
};

const fixture = (log: string) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ccf-r12-'));
  mkdirSync(path.join(dir, 'scripts', 'lib'), { recursive: true });
  copyFileSync(GATE, path.join(dir, 'scripts', 'check-change-forms.mjs'));
  copyFileSync(GATE_ROOT_LIB, path.join(dir, 'scripts', 'lib', 'gate-root.mjs'));
  copyFileSync(ASSERT_LIB, path.join(dir, 'scripts', 'lib', 'change-forms-asserts.mjs'));
  copyFileSync(FACTS_LIB, path.join(dir, 'scripts', 'lib', 'value-facts.mjs'));
  writeFileSync(path.join(dir, 'RSI-REVIEW-LOG-NEW.md'), log, 'utf8');
  // snapshot: 白名单要求仓内路径存在；夹具里落这两个供 snapshot 绿例命中
  mkdirSync(path.join(dir, 'docs', 'agent'), { recursive: true });
  writeFileSync(path.join(dir, 'docs', 'agent', 'CODELENS-MANUAL.md'), '# manual\n');
  writeFileSync(path.join(dir, 'docs', 'x.md'), '# x\n');
  return dir;
};

const head = `# log\n\n${SEVEN}${ROW7}\n## 需求池（搁置）\n\n${FIVE}${ROW5}\n`;
const SINCE = '<!-- change-forms: since=R12-1 -->';
const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@t',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@t',
};
const git = (dir: string, args: string[]) => spawnSync('git', args, { cwd: dir, encoding: 'utf8', env: gitEnv });

describe('check:change-forms · R12-1 F5/F6/F7（since 口径）', () => {
  it('F5 红例一：变更单缺 `回滚点=` 字段 → exit 1', () => {
    const log = `${head}\n${SINCE}\n\n- **R12-1｜治理｜闸扩展**：扩 check-change-forms F5/F6/F7；判据= check:change-forms；闸门= 不放宽；账本= §4 附 1 行\n`;
    const r = runIn(fixture(log));
    expect(r.status, r.stdout).toBe(1);
    expect(r.stdout).toContain('F5');
    expect(r.stdout).toContain('回滚点');
  });

  const ticketWith = (rollback: string) =>
    `- **R12-1｜治理｜闸扩展**：扩闸；回滚点= ${rollback}；判据= x；闸门= y；账本= z\n`;

  it('F5 矩阵 · PASS ×3：tag / commit: / snapshot: 整值锚定命中 → exit 0', () => {
    for (const ok of ['v2.88.0', 'commit:deadbeef', 'snapshot:docs/agent/CODELENS-MANUAL.md']) {
      const log = `${head}\n${SINCE}\n\n${ticketWith(ok)}`;
      const r = runIn(fixture(log));
      expect(r.status, `${ok}\n${r.stdout}`).toBe(0);
      expect(r.stdout).toContain('回滚点合规');
    }
  }, TEST_TIMEOUT);

  it('F5 矩阵 · FAIL ×5+：占位 / 备注夹带版本号 / 二次键名 / 裸相对路径 / snapshot 缺失 → exit 1', () => {
    for (const bad of [
      '无（见 v2.88.0）',
      '待定，参考 v2.87.0',
      '无；备注 回滚点= v2.88.0',
      '后补',
      '../../etc/passwd',
      'snapshot:docs/agent/does-not-exist.md',
      // R13-复评 · C5 同批：含中文一律 FAIL（结构式，不再靠"剥离括号后残余"放行）
      'v2.88.0（备注：git revert 本轮）',
      'v2.88.0 备注见 changelog',
      'commit:deadbeef（回滚整段）',
    ]) {
      const log = `${head}\n${SINCE}\n\n${ticketWith(bad)}`;
      const r = runIn(fixture(log));
      expect(r.status, `${bad}\n${r.stdout}`).toBe(1);
      expect(r.stdout).toContain('缺合规回滚点');
    }
  }, TEST_TIMEOUT);

  it('F5 绿例三：中文理由写在旁边字段 `；回滚方式=` → PASS（理由不许挤进值里，但允许并列）', () => {
    const log = `${head}\n${SINCE}\n\n- **R12-1｜治理｜闸扩展**：扩闸；回滚点= v2.87.0；回滚方式= git revert 本轮 R12-1 段；判据= x；闸门= y；账本= z\n`;
    const r = runIn(fixture(log));
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toContain('回滚点合规');
  }, TEST_TIMEOUT);

  it('F5 红例二：自由文本未命中四类整值 → exit 1', () => {
    const free = `${head}\n${SINCE}\n\n- **R12-1｜治理｜闸扩展**：扩闸；回滚点=那个旧版本再说；判据= x；闸门= y；账本= z\n`;
    const r2 = runIn(fixture(free));
    expect(r2.status, r2.stdout).toBe(1);
    expect(r2.stdout).toContain('缺合规回滚点');
  }, TEST_TIMEOUT);

  it('F5 红例三（防伪造假绿）：正文先写合规值、真字段写 `回滚点=无` → 必须 FAIL', () => {
    const log = `${head}\n${SINCE}\n\n- **R12-1｜治理｜闸扩展**：口径见 回滚点=v2.87.0；回滚点=无；判据= x；闸门= y；账本= z\n`;
    const r = runIn(fixture(log));
    expect(r.status, r.stdout).toBe(1);
    expect(r.stdout).toContain('缺合规回滚点');
  }, TEST_TIMEOUT);

  it('F5 绿例一：正文自指提及字段名、真字段写合规值 → PASS（防自指假红）', () => {
    const log = `${head}\n${SINCE}\n\n- **R12-1｜治理｜闸扩展**：本单必含 回滚点= 字段；回滚点=snapshot:docs/x.md；判据= x；闸门= y；账本= z\n`;
    const r = runIn(fixture(log));
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toContain('回滚点合规');
  }, TEST_TIMEOUT);

  it('F5 绿例二：回滚点命中 sha / tag / snapshot: 之一 → PASS（since=R12-1 起 1 张）', () => {
    const sha = `${head}\n${SINCE}\n\n- **R12-1｜治理｜闸扩展**：回滚点=6a9bce4；判据= x；闸门= y；账本= z\n`;
    const r = runIn(fixture(sha));
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toContain('回滚点合规');

    const tag = `${head}\n${SINCE}\n\n- **R12-1｜治理｜闸扩展**：回滚点=v2.87.0；判据= x；闸门= y；账本= z\n`;
    const rTag = runIn(fixture(tag));
    expect(rTag.status, rTag.stdout).toBe(0);

    const snap = `${head}\n${SINCE}\n\n- **R12-1｜治理｜闸扩展**：回滚点=snapshot:docs/x.md；判据= x；闸门= y；账本= z\n`;
    const rSnap = runIn(fixture(snap));
    expect(rSnap.status, rSnap.stdout).toBe(0);
  }, TEST_TIMEOUT);

  it('F6 红例一：重构单停止条件命中占位词（视情况 / 等等 / 尽量 / 后面再说 / 待定）→ exit 1', () => {
    const placeholders = ['视情况而定', '等等', '尽量', '后面再说', '待定'];
    for (const w of placeholders) {
      const log = `${head}\n${SINCE}\n\n- **R12-1｜重构｜精简**：目标度量=行数 1543→1507；停止条件=${w}；回滚点=v2.87.0；判据= x；闸门= y；账本= z\n`;
      const r = runIn(fixture(log));
      expect(r.status, `${w}\n${r.stdout}`).toBe(1);
      expect(r.stdout).toContain('目标度量');
    }
  }, TEST_TIMEOUT);

  it('F6 红例二：重构单缺 `目标度量=` / `停止条件=` 任一 → exit 1', () => {
    const noStop = `${head}\n${SINCE}\n\n- **R12-1｜重构｜精简**：目标度量=行数 1543→1507；回滚点=v2.87.0；判据= x；闸门= y；账本= z\n`;
    const r1 = runIn(fixture(noStop));
    expect(r1.status, r1.stdout).toBe(1);
    expect(r1.stdout).toContain('齐套');

    const noMetric = `${head}\n${SINCE}\n\n- **R12-1｜重构｜精简**：停止条件=剩余未用 import 清零即停；回滚点=v2.87.0；判据= x；闸门= y；账本= z\n`;
    const r2 = runIn(fixture(noMetric));
    expect(r2.status, r2.stdout).toBe(1);
  }, TEST_TIMEOUT);

  it('F6 绿例：重构单目标度量 + 停止条件齐套且非占位 → PASS', () => {
    const log = `${head}\n${SINCE}\n\n- **R12-1｜重构｜精简**：目标度量=行数 1543→1507；停止条件=剩余未用 import 清零即停；回滚点=v2.87.0；判据= x；闸门= y；账本= z\n`;
    const r = runIn(fixture(log));
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toContain('停止条件齐套');
  }, TEST_TIMEOUT);

  it('F7 红例：测试文件 0 命中改动符号 → WARN 读数，退出码仍 0（0 命中 ≠ PASS）', () => {
    const dir = fixture(`${head}\n${SINCE}\n\n- **R12-1｜治理｜闸扩展**：回滚点=v2.87.0；判据= x；闸门= y；账本= z\n`);
    expect(git(dir, ['init', '-q', '-b', 'main']).status).toBe(0);
    writeFileSync(path.join(dir, 'README.md'), 'x\n');
    git(dir, ['add', '-A']);
    expect(git(dir, ['commit', '-qm', 'base']).status).toBe(0);
    const base = git(dir, ['rev-parse', 'HEAD']).stdout.trim();

    mkdirSync(path.join(dir, 'server', 'src'), { recursive: true });
    mkdirSync(path.join(dir, 'server', 'tests'), { recursive: true });
    writeFileSync(path.join(dir, 'server', 'src', 'a.ts'), 'export const alphaHelper = 1;\n');
    // 空断言：测试挂名，未触任何改动符号
    writeFileSync(path.join(dir, 'server', 'tests', 'a.test.ts'), 'it("x", () => {});\n');
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-qm', 'with test']);

    const r = runIn(dir, [`--base=${base}`]);
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toContain('F7');
    expect(r.stdout).toContain('WARN');
    expect(r.stdout).toContain('扫 1 个测试文件，命中 0');
    expect(r.stdout).toContain('0 命中 ≠ PASS');
  }, TEST_TIMEOUT);

  it('F7 绿例：测试 import 改动符号 → PASS（命中数如实读数）', () => {
    const dir = fixture(`${head}\n${SINCE}\n\n- **R12-1｜治理｜闸扩展**：回滚点=v2.87.0；判据= x；闸门= y；账本= z\n`);
    expect(git(dir, ['init', '-q', '-b', 'main']).status).toBe(0);
    writeFileSync(path.join(dir, 'README.md'), 'y\n');
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-qm', 'base']);
    const base = git(dir, ['rev-parse', 'HEAD']).stdout.trim();

    mkdirSync(path.join(dir, 'server', 'src'), { recursive: true });
    mkdirSync(path.join(dir, 'server', 'tests'), { recursive: true });
    writeFileSync(path.join(dir, 'server', 'src', 'a.ts'), 'export const alphaHelper = 1;\n');
    writeFileSync(
      path.join(dir, 'server', 'tests', 'a.test.ts'),
      "import { alphaHelper } from '../src/a';\nit('x', () => { expect(alphaHelper).toBe(1); });\n",
    );
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-qm', 'with test']);

    const r = runIn(dir, [`--base=${base}`]);
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toContain('符号命中：1/1 个测试文件命中改动符号');
  }, TEST_TIMEOUT);
});
