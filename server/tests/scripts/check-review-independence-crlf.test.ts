/**
 * 判据 · 评审独立性闸的换行归一（R99-C1 / 来源 R99-G2）
 *
 * ## 缺陷背景（本轮开工实测，读数见 docs/review/round99-facts.json）
 *
 * CI 阻断门禁 `check:review-independence`（`.github/workflows/ci.yml:92`）**R5 FAIL**：
 *
 *     [FAIL] R5 7 张 D2 记录不合规
 *            每张都是：红队身份缺「独立实例」「非生产者」；红队结论缺分数；蓝军结论缺分数；
 *            裁决段缺逐击处置（修 / 不改）；裁决段缺理由
 *
 * 而 7 张 D2 记录（`docs/review/d2/v2.88.1…v2.88.7.md`）**四件套齐全** ——
 * 红队身份 / 红队分数 / 蓝军分数 / 裁决逐击处置都在正文里，字段一个不缺。
 *
 * ## 根因（本轮实测，非推测）
 *
 * 7 张记录全部是 **CRLF**（`\r\n`；`CR 数 == LF 数`）。闸的 `headings()` 用
 * `/^#{2,3}\s*(?:\d+[.、]\s*)?(.+)$/` 切段，`$` 在 CRLF 行尾前**不吃 `\r`**：
 *
 *     标题原始串 = "## 红队身份\r"  → 正则匹配 false  → 该段被当成不存在 → 五个字段全判缺
 *     标题归一后 = "## 红队身份"    → 正则匹配 true
 *
 * 于是「内容齐」被「读入没归一换行」吃成「字段全缺」= **判据自身假红**。
 *
 * ## 口径（四条，缺一不可）
 *
 * 1. **闸读入必须归一换行**：闸的读入口把 `\r\n` / `\r` 归一为 `\n`（读入处一次修，
 *    不是给每条正则打补丁）。
 * 2. **真仓读数转绿**：归一后 7 张 D2 记录四件齐 → R5 PASS（这是红→绿的直接读数）。
 * 3. **反向探针**：把同一份 D2 记录的字段**真删掉**（红队分数删空）→ 闸必须仍然 FAIL。
 *    「归一换行」不能变成「不判了」的弱判据。
 * 4. **判别力自证**：同一份记录，CRLF 与 LF 两种编码下判决**必须一致**（都是 pass）；
 *    字段缺失时两种编码下**都必须 fail**。
 *
 * 为什么不改 D2 记录（关键取舍）：7 张记录是**审查证据**。改证据去迁就判据
 * = 把「审查过」变成「改到能过」。证据不动，动读入。
 */
import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const script = path.join(repoRoot, 'scripts', 'check-review-independence.mjs');
const GATE_SRC = readFileSync(script, 'utf8');

const run = (args: string[], cwd = repoRoot) =>
  spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', timeout: 60_000 });

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
};

/** 造一个最小夹具仓库：一提交一 tag，可指定 D2 记录的编码（crlf / lf）与内容。 */
function fixtureRepo(d2Body: string, opts: { crlf?: boolean } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'd2crlf-'));
  const git = (args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: GIT_ENV });
  const eol = (s: string) => (opts.crlf ? s.replace(/\n/g, '\r\n') : s);
  git(['init', '-q', '-b', 'main']);
  writeFileSync(path.join(dir, 'baseline.txt'), 'base\n');
  git(['add', '.']);
  git(['commit', '-q', '-m', 'base']);
  mkdirSync(path.join(dir, 'server', 'src', 'services', 'tools'), { recursive: true });
  writeFileSync(path.join(dir, 'server', 'src', 'services', 'tools', 'write-intent.ts'), '// touched\n');
  writeFileSync(path.join(dir, 'CHANGELOG.md'), '# 日志\n\n## [0.1.0] - 2026-12-25\n\n独立性：D2\n');
  mkdirSync(path.join(dir, 'docs', 'review', 'd2'), { recursive: true });
  writeFileSync(path.join(dir, 'docs', 'review', 'd2', 'v0.1.0.md'), eol(d2Body));
  git(['add', '.']);
  git(['commit', '-q', '-m', 'round 0.1.0']);
  git(['tag', 'v0.1.0']);
  return dir;
}

const D2_BODY = `# D2 记录 · v0.1.0

## 1. 红队身份
独立实例（非生产者），只读，未参与本轮实现。

## 2. 红队结论与分数
分数：83。结论：未击破。

## 3. 蓝军结论与分数
分数：84.35。结论：与红队分歧 1.35 分。

## 4. 裁决与逐击处置
- A-1：不改。理由：审计台账是拒绝事件载体。
- A-2：修。理由：见 v0.1.0。

## 5. 权限面清单
- write-intent.ts
`;

describe('R99-C1 · 评审独立性闸的换行归一（CI 阻断门禁 R5 假红 → 绿）', () => {
  it('① 闸的读入口归一换行（\r\n / \r → \n），不是给每条正则打补丁', () => {
    expect(
      /replace\(\/\\r\\n\?\/g,\s*'\\n'\)|replace\(\/\\r\\n\/g/.test(GATE_SRC),
      '闸的读入口必须把 CRLF 归一（读入处一次修，而不是每条正则各加 \\r?）',
    ).toBe(true);
  });

  it('② 真仓读数转绿：R5 不再是 FAIL（7 张 D2 记录四件齐）', () => {
    const r = run(['--json']);
    const out = JSON.parse(r.stdout);
    const r5 = out.checks.find((c: { check: string }) => c.check === 'R5');
    expect(r5, 'R5 检查项必须存在').toBeTruthy();
    expect(r5.status, `R5 仍红：${r5.msg} ${r5.detail ?? ''}`).toBe('PASS');
    expect(out.ok, '整闸应转绿').toBe(true);
  });

  it('③ 反向探针：真删掉字段 → 闸仍必须 FAIL（归一换行 ≠ 不判了）', () => {
    const broken = D2_BODY.replace('分数：83。', '分数：待补。').replace('分数：84.35。', '分数：待补。');
    const dir = fixtureRepo(broken, { crlf: true });
    const r = run([`--root=${dir}`]);
    expect(r.status, r.stdout + r.stderr).toBe(1);
    expect(r.stdout).toMatch(/红队|蓝军/);
  });

  it('④ 判别力自证：同一份记录 CRLF / LF 两种编码下判决必须一致', () => {
    const dirCrlf = fixtureRepo(D2_BODY, { crlf: true });
    const dirLf = fixtureRepo(D2_BODY, { crlf: false });
    const a = run([`--root=${dirCrlf}`]);
    const b = run([`--root=${dirLf}`]);
    expect(a.status, `CRLF 夹具：${a.stdout}${a.stderr}`).toBe(0);
    expect(b.status, `LF 夹具：${b.stdout}${b.stderr}`).toBe(0);
    expect(a.status).toBe(b.status);
  });
});
