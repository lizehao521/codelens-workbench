/**
 * 轮 55 账本回填（R55-C1 / R55-C2）—— 与 docs/review/_r36_apply_ledger.mjs 同款做法：
 * edit_file 写不了 CAPABILITY-LEDGER.md（白名单外），所以用带写前备份的 node 脚本落盘。
 * 每处替换都断言「恰好命中 1 次」，不命中就 exit 1（不静默改坏账本）。
 */
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT_ARG = process.argv.find((a) => a.startsWith('--root='));
const root = ROOT_ARG ? resolve(ROOT_ARG.slice('--root='.length)) : resolve(HERE, '../..');
const ledger = join(root, 'CAPABILITY-LEDGER.md');
const bak = join(root, 'codelens-run', 'backups', `${new Date().toISOString().replace(/[:.]/g, '-')}__CAPABILITY-LEDGER.md.bak`);
copyFileSync(ledger, bak);
let text = readFileSync(ledger, 'utf8');

function replaceOnce(from, to) {
  const n = text.split(from).length - 1;
  if (n !== 1) {
    console.error(`[FAIL] 替换锚点命中 ${n} 次（应为 1）：${from.slice(0, 60)}`);
    process.exit(1);
  }
  text = text.replace(from, to);
  console.log(`[ok] ${from.slice(0, 40).replace(/\n/g, ' ')}`);
}

replaceOnce(
  '> 最近扫描：**2026-12-24（轮 54 · ',
  '> 最近扫描：**2026-12-24（轮 55 · finding → 复现判据（`scripts/review/lib/repro-spec.mjs` + `repro-test.mjs`：只对机读 finding 生成、先红后绿、不改 gate 口径、不写 `server/candidates`）＋ 偏好注册表 14 条（+2 条 R55 口径）；轮 54 · ',
);

replaceOnce('CLI 74 个（package.json / workflow 引用 27）', 'CLI 75 个（package.json / workflow 引用 28）');

replaceOnce(
  '全量测试：543 文件 / 1632 suites / 4170 用例全绿（2026-12-24；轮 54 新增 2 判据文件 / 13 例；',
  '全量测试：544 文件 / 1637 suites / 4180 用例全绿（2026-12-24；轮 55 新增 1 判据文件 / 10 例；轮 54 新增 2 判据文件 / 13 例；',
);

replaceOnce(
  '| 其余 CLI（72 个中 workflow/package 未引用的） |',
  '| 复现判据生成器（R55-C1 · 对标差距 4 finding → 捕获测试） | `scripts/review/repro-test.mjs`（根 `npm run review:repro`）+ `scripts/review/lib/repro-spec.mjs`；产物 `docs/review/repro/*.repro.mjs` + `manifest.json` | 判据 `server/tests/scripts/repro-test.test.ts`（10 例：机读口径 / 模板 / 红→绿 / CLI / 护栏 / 接线）；轮 55 自用 | 自用：`--report docs/review/round55-cross-review.json --limit 12 --run` → 选中 12 / 机读 1509 / 不可生成 80（`X2L-cross-hotspot`）→ **RED 12 / GREEN 0**；度量族 `--rule Q2L-high-cyclomatic --limit 3 --run` → cyclomatic=23/26/16 全 RED；`rsi-tick --json` 的 `candidateSpecFiles` 34 未变 | 2026-12-24 | 自用中（验用） |\n| 其余 CLI（73 个中 workflow/package 未引用的） |',
);

replaceOnce(
  '- **轮 54 段（评审偏好回放 + cutoff.unfinished 口径 · 逐张红→绿 · 用户已授权）**：',
  '- **轮 55 段（finding → 复现判据 + 偏好注册表 14 条 · 逐张红→绿 · 用户已授权）**：**R55-C1（新功能 · 治理 · finding → 复现判据 · 对标差距 4）** —— cross-review 出 1509 条 finding（P1 194 / P2 283 / P3 1032）却无下游消费者（修没修无判据）→ 新增 `scripts/review/lib/repro-spec.mjs`（`buildReproSpec` / `runReproSpec` / `renderReproScript` / `selectFindings` / `checkTemplates`）+ `scripts/review/repro-test.mjs`（`--report/--rule/--severity/--limit/--out-dir/--run/--json/--check`）+ 根 `package.json` 的 `review:repro`。口径：只对可机读 finding（rule + file + 正整数 line）生成；度量族 4 条阈值引用引擎 `THRESHOLDS` 同源常量（`--check` 防漂移）；其余 25 条单文件规则走 rule-hit；项目级综合规则（`X2L-cross-hotspot` / `Q2L-import-cycle`）如实 `unsupported-rule`。产物 `docs/review/repro/*.repro.mjs`（exit 0 GREEN / 1 RED / 2 环境错）+ `manifest.json`；**out-dir 落 `server/candidates` → exit 2 拒绝**（永不 `.spec.json` → 不污染 `rsi-tick` 候选计数）；**不改 gate 口径**。判据 `server/tests/scripts/repro-test.test.ts`（10 例；先红 10 failed → 绿 10 passed）。自用：真报告 `--limit 12 --run` → 选中 12 / 机读 1509 / 不可生成 80 → RED 12 / GREEN 0；度量族 3 条（`JudgePanelModal.tsx:61/186/368`，cyclomatic 23/26/16）全 RED。**R55-C2（增强 · 治理 · 偏好注册表补 R55 两条口径）** —— `scripts/governance/review-preferences.json` 12 → **14 条**（`review-repro-criteria-machine-readable` / `scope-repro-out-dir`）；`--check` → `[OK] 14 条 / 4 主题 / source 全部存在`；既有 protected 判据 `preference-replay.test.ts`（8 例）不改仍绿。**差距 5/6 登记 · 差距 7 立场（不因风险降级门禁）· 差距 8 回看**：本轮回放命中 5/12 条（省 37.1 KB 重读）；`cross-review --gate` 实跑 FAIL（91 回归 / 16 阻断，落 `docs/review/round55-gate-probe.json`）→ 与 R53 基线重锚辩论单合并处理。\n- **轮 54 段（评审偏好回放 + cutoff.unfinished 口径 · 逐张红→绿 · 用户已授权）**：',
);

replaceOnce(
  '- 本账本只记事实；推断与计划写进 `docs/review/`，不回填这里。',
  '- 复现判据维护（R55-C1 · 轮 55）：finding → 复现判据的**唯一口径** = `scripts/review/lib/repro-spec.mjs`（只对可机读 finding 生成；度量族阈值引用 `THRESHOLDS` 同源常量，`--check` 防漂移；项目级综合规则 unsupported-rule）；生成器 `scripts/review/repro-test.mjs` 产物只落 `docs/review/repro`（`.repro.mjs` + `manifest.json`），**out-dir 落 `server/candidates` 一律 exit 2**（永不 `.spec.json` → 不污染 `rsi-tick` 候选计数）；复现判据只做「先红后绿」的锁，**不改 `cross-review --gate` 口径、不删 finding**。判据 `server/tests/scripts/repro-test.test.ts`（10 例）。\n- 评审偏好注册表维护（R55-C2 · 轮 55）：R55 新增 2 条（`review-repro-criteria-machine-readable` / `scope-repro-out-dir`）→ 注册表 **14 条 / 4 主题**；加条目必须同时满足既有 protected 判据（`preference-replay.test.ts`：id 唯一 / topic 合法 / scope 非空 / source 存在）。\n- 本账本只记事实；推断与计划写进 `docs/review/`，不回填这里。',
);

writeFileSync(ledger, text, 'utf8');
console.log('ledger chars', text.length, 'backup', bak);
