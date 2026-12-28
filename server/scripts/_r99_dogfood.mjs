// 轮 99 自用验用（R99-C1）：闸能红也能绿 —— 正跑 → 删字段 → 闸必须红 → 还原 → 闸必须绿
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const script = path.join(ROOT, 'scripts', 'check-review-independence.mjs');
const run = (args) => spawnSync(process.execPath, [script, ...args], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null',
};
const D2_BODY = `# D2 记录 · v0.1.0

## 1. 红队身份
独立实例（非生产者），只读，未参与本轮实现。

## 2. 红队结论与分数
分数：83。结论：未击破。

## 3. 蓝军结论与分数
分数：84.35。结论：与红队分歧 1.35 分。

## 4. 裁决与逐击处置
- A-1：不改。理由：审计台账是拒绝事件载体。

## 5. 权限面清单
- write-intent.ts
`;
const build = (body, crlf) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'r99dog-'));
  const git = (args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: GIT_ENV });
  const eol = (s) => (crlf ? s.replace(/\n/g, '\r\n') : s);
  git(['init', '-q', '-b', 'main']);
  writeFileSync(path.join(dir, 'baseline.txt'), 'base\n');
  git(['add', '.']); git(['commit', '-q', '-m', 'base']);
  mkdirSync(path.join(dir, 'server', 'src', 'services', 'tools'), { recursive: true });
  writeFileSync(path.join(dir, 'server', 'src', 'services', 'tools', 'write-intent.ts'), '// touched\n');
  writeFileSync(path.join(dir, 'CHANGELOG.md'), '# 日志\n\n## [0.1.0] - 2026-12-25\n\n独立性：D2\n');
  mkdirSync(path.join(dir, 'docs', 'review', 'd2'), { recursive: true });
  writeFileSync(path.join(dir, 'docs', 'review', 'd2', 'v0.1.0.md'), eol(body));
  git(['add', '.']); git(['commit', '-q', '-m', 'round 0.1.0']); git(['tag', 'v0.1.0']);
  return dir;
};

const fails = [];
const chk = (name, cond, detail) => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${name} :: ${detail}`); if (!cond) fails.push(name); };

// 1) 真仓：闸必须绿（R5 从 FAIL → PASS）
const real = run(['--json']);
const realOut = JSON.parse(real.stdout);
const r5 = realOut.checks.find((c) => c.check === 'R5');
chk('真仓 R5', r5?.status === 'PASS', `exit=${real.status} R5=${r5?.status} msg=${r5?.msg}`);

// 2) CRLF 夹具（完整记录）→ 闸必须绿
const goodCrlf = build(D2_BODY, true);
const g1 = run([`--root=${goodCrlf}`]);
chk('CRLF 完整记录', g1.status === 0, `exit=${g1.status}`);

// 3) CRLF 夹具 + 删掉红队分数 → 闸必须红（判别力：归一换行 ≠ 不判了）
const broken = build(D2_BODY.replace('分数：83。', '分数：待补。'), true);
const g2 = run([`--root=${broken}`]);
chk('CRLF 删分数必须红', g2.status === 1, `exit=${g2.status} :: ${(g2.stdout.match(/R5[^\n]*/) ?? [''])[0]}`);

// 4) LF 夹具（完整记录）→ 闸必须绿（与 CRLF 判决一致）
const goodLf = build(D2_BODY, false);
const g3 = run([`--root=${goodLf}`]);
chk('LF 完整记录', g3.status === 0, `exit=${g3.status}`);
chk('CRLF 与 LF 判决一致', g1.status === g3.status, `crlf=${g1.status} lf=${g3.status}`);

console.log(`\nFAIL=${fails.length}/${5}`);
process.exit(fails.length ? 1 : 0);
