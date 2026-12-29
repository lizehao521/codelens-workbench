# 轮 127 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 2/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

开工基线注意：本轮实测基线与轮 126 收口记录**不一致**——轮 126 记「棘轮闸 exit 0 / 既有红 8 条」，本轮开工实测**棘轮闸 exit 1**（`server/src/services/rsi/defect-registrar.ts` 329 行 > 300，且不在棘轮清单）、**全量既有红 25 条 / 15 文件**。已用 `git diff HEAD -- <该文件>` 确认为空（HEAD 即如此）+ `git stash` 对照（stash 前后同红），判定为**基线漂移（非本轮引入）**，另立 `R127-C2`。本轮验收只对本轮引入的红负责。

---

# 轮 127 收口正文 · 自主 RSI（backlog 择优）· 20 轮任务第 2/20 轮

## ① 自主 RSI 择优声明

**选中的单**：`R127-C1` —— **自用探针根解析必须锚定脚本位置（与 `scripts/lib/gate-root.mjs` 同口径）**（backlog `R126-C4`）

**择优理由**（影响面 × 风险 × 依赖）：
- **实测已红、且是「验用跑不成」型**：开工实测 `cwd=server` 下跑 `_r124_dogfood.mjs` → **exit 1，stdout 为空，`node:fs` ENOENT 直接抛**。也就是说自用验用回路在非常规 cwd（CI 多在 `server/` 下跑）**根本没跑起来**——与 R126-C1 修的「探针被 exit=1 掩盖」是同一族假绿，但这次更彻底：连读数都没有（§18.3「status=success ≠ 做成了事」的反面：跑不成 ≠ 被拦住）。
- **同源性**：R124-C1 修过**闸侧**的根解析（`--root= > cwd > 脚本位置`），但**探针侧**另写了一套 `const ROOT = process.cwd()`——探针与闸各算各的根，是同一缺陷的另一半面。
- **依赖为零 + 同构批量**：`docs/review/*.mjs` 扫描实测 14 个文件用 `process.cwd()`，其中 4 个属本轮同一探针族（`_r124_dogfood` / `_r126_dogfood` / `_r126_sum` / `_r126_cleanup`），同一契约同一改法，按 §5.5 **批量同构豁免（N≥3）**合并为 1 张单，共用一次判据与一次自用验用。其余 10 个（`_guardian6*_apply_log` / `_r55_apply_ledger` / `_r6x_metrics` 等历史一次性脚本）不属本族，**未顺手改**，另立 `R127-C3`。
- **其余 backlog 均更次或不可执行**：`R126-C3`（`R124-C2` 条目失实）/ `R120-C3` / `R84-C1` 需人裁决；`R126-C2`（L2/L3 未接线）是既有欠账、非红闸门；`R125-C3`（审计 root 记法）是同族但影响面更小，**未顺手修**，留待下一轮。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 闸三问 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| **R127-C1** | 修复（批量同构 N=4） | backlog R126-C4 | `docs/review/_r124_dogfood.mjs`、`_r126_dogfood.mjs`、`_r126_sum.mjs`、`_r126_cleanup.mjs`（根解析改锚定脚本位置 + 保留 `--root=` 覆盖）；新增 `server/tests/probe-root-anchor.test.ts`（5 条） | 5 条判据红→绿 + 破坏夹具 3/3 KILLED + 自用探针 5/5 | 判据=5 单测+3 变异体；闸门=行数棘轮闸 + `r124-probe-tighten-reason` 调用方回归；账本=本记录+对账表 | `git revert d9438e7` | **验收绿** |

**未顺手修（另立单）**：
- `R127-C2`（新立）**基线漂移**：`defect-registrar.ts` 329 行越线 → 棘轮闸 exit 1 + `defect-registrar-lines` 2 条红 + 探针整体 `pass=false` 透传。HEAD 即如此，非本轮引入。
- `R127-C3`（新立）其余 10 个历史一次性脚本仍用裸 `process.cwd()`（`_guardian67/68/69_apply_log`、`_r55_apply_ledger`、`_r62_extract`、`_r62_fns`、`_r66_metrics`、`_r67_metrics`、`_r124_mutation_probe`、`_r122_dogfood` 的字符串匹配处）。
- `R127-C4`（新立）`r124-probe-tighten-reason` ③ / `gate-root-resolve` ④ 两条判据把「真实棘轮闸 exit 0」当断言，闸一有既有红就连坐红——判据与全局闸状态耦合，应解耦（本单已在新判据里用「读数自洽」口径规避，但未改那两条旧判据）。

## ③ 逐单红→绿读数

**R127-C1 · 修复 · 来源 backlog R126-C4**

① **判据/红**：`vitest run tests/probe-root-anchor.test.ts` → **exit 1，4 failed / 1 passed**。
- ①红：`expected 'const ROOT = process.cwd();' to contain 'import.meta.url'`；
- ②红：`cwd=server` 下 `_r124_dogfood.mjs` exit 1（`stderr=node:fs:439 … readFileUtf8`）；
- ③红：`_r126_dogfood.mjs` 同因 exit 1；
- ⑤红：`--root=` 覆盖在非常规 cwd 下也救不回来（探针自己先崩在 REAL_BASELINE 读取）。
- ④当时即绿 = 正向基线断言（常规入口本就自洽），非假绿。

② **实现到绿**：4 个探针统一改成
```js
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ARG = process.argv.find((a) => a.startsWith('--root='));
const ROOT = ROOT_ARG ? path.resolve(ROOT_ARG.slice('--root='.length)) : path.resolve(HERE, '../..');
```
（与 `gate-root.mjs` 的 `rootFromHere(url, 2)` 同语义；保留 `--root=` 覆盖，**契约不变，只换默认根来源**。）
**读数：exit 1（4 failed / 1 passed）→ exit 0（5 passed / 0 failed）**。

③ **自用验用**（`_r127_dogfood.mjs` → `round127-dogfood.txt`）：
- [1] cwd=仓库根 `_r124` exit 0 + 四条读数自洽 ✓
- [2] cwd=server `_r124` exit 0 + 四条读数自洽 ✓（改前 ENOENT 崩溃）
- [3] cwd=server + `--root=仓库根` exit 0 + 读数自洽 ✓
- [4] cwd=server `_r126` 跑完不崩 + 四条读数自洽 ✓（改前 stdout 为空）
- [5] 真实 `scripts/file-size-baseline.json` 字节不变 ✓ → **pass=true（5/5）**

**破坏夹具**（`_r127_mutation_probe.mjs` → `round127-mutation.txt`）：基线 GREEN；**M1 KILLED**（`_r124` 回到裸 cwd → ①②⑤ 红）｜**M2 KILLED**（锚错层 `HERE/..` → ②③④⑤ 红）｜**M3 KILLED**（`_r126` 回到裸 cwd → ①③ 红）→ **3/3 KILLED**，无 FIXTURE-ERROR。

④ **对账/账本/提交**：状态 = **验收绿**；提交 `d9438e7`（20 文件精确路径，`git diff --cached --name-only` 核过无既有脏文件）。

## ④ 判据塔验收（§18 · L0–L3 三态）

| 层 | 三态 | 说明 |
|---|---|---|
| **L0** 机械判据 | **pass** | 5 条单测全绿；typecheck exit 0；破坏夹具 3/3 KILLED；真实清单字节不变 |
| **L1** 结构化/过程层 | **pass** | 四步齐全；红→绿有机器可读产出（`_r127_red2.txt` → `_r127_green3.txt`）；本轮引入的红 0 条 |
| **L2** 语义层 | **unexec** | 无 L2 评估器接线（`assessor_not_wired`）；**UNEXEC ≠ PASS**，不进覆盖率分子 |
| **L3** 对抗层 | **unexec** | 无独立红队接线；本轮以破坏夹具作 L0 层对抗证据，**不冒充 L3 判决** |

**覆盖率口径**：分母只算 `available === true` 的层 = **L0、L1（2 层）**；2/2 pass → 覆盖率 1.0，无 fail → **RunVerdict = pass**。**基线豁免**：既有红 25 条与本轮无关；**本轮引入新红 = 0**。

## ⑤ 全量回归结果

| 门 | 命令 | 读数 |
|---|---|---|
| typecheck | `tsc --noEmit`（cwd=server） | **exit 0** |
| 本轮靶区 | `vitest run tests/probe-root-anchor.test.ts` | **5 passed / 0 failed** |
| 调用方回归 | `tests/r124-probe-tighten-reason.test.ts` + `tests/gate-root-resolve.test.ts` | 3 passed / 1 failed 与 5 passed / 1 failed —— 两条红均为**基线既有红**（stash 对照证实改前同红），非本轮引入 |
| 行数棘轮闸 | `node scripts/check-file-size.mjs` | **exit 1（基线既有红）**：`defect-registrar.ts` 329 行越线；1762 文件 / 1 越线 |
| 全量（server） | `vitest run --reporter=json` | 4663 tests：**4636 passed / 25 failed / 2 pending**；1827 suites / 30 failed；**exit 1（既有红）** |

**本轮引入新红：0**（基线 25 failed → 25 failed，红名单逐条一致；**+5 passed** = 本轮 5 条新判据，全量里确认全 passed）。
**基线漂移提示**：轮 126 收口记「既有红 8 条 / 棘轮闸 exit 0」，本轮开工实测为 25 条 / exit 1。差异主因是 `defect-registrar.ts` 越线连锁（棘轮闸红 → `r124-probe-tighten-reason`③、`gate-root-resolve`④ 等透传红）+ 一批环境类红（`bridge-selftest` / `post-sync-verify` / `agent-verify` / `suite-env-hermetic` 等）。已另立 `R127-C2`，本轮不修。

## ⑥ 交付物路径

| 类型 | 路径 |
|---|---|
| 轮次记录 | `docs/review/round127-rsi-round.md`（含合并节） |
| 探针修复 | `docs/review/_r124_dogfood.mjs`、`_r126_dogfood.mjs`、`_r126_sum.mjs`、`_r126_cleanup.mjs` |
| 新增判据 | `server/tests/probe-root-anchor.test.ts`（5 条） |
| 破坏夹具 + 留痕 | `docs/review/_r127_mutation_probe.mjs`、`round127-mutation.txt`（3/3 KILLED） |
| 自用探针 + 留痕 | `docs/review/_r127_dogfood.mjs`、`round127-dogfood.txt`（5/5 pass=true） |
| 辅助 / 读数 | `_r127_scan.mjs`、`_r127_run.mjs`、`_r127_sum.mjs`、`_r127_cleanup.mjs`、`_r127_red2.txt`、`_r127_green3.txt`、`_r127_full_before.json`、`_r127_full_after.json`、`_r127_sum_result.txt`、`_r127_baseline_check_tighten.txt`（stash 对照证据） |
| 提交 | `d9438e7`（20 文件精确路径） |

## ⑦ 剩余 backlog

| 条目 | 状态 |
|---|---|
| **R127-C1** | **本轮验收绿**（R126-C4 闭合） |
| **R127-C2**（新立）基线漂移：`defect-registrar.ts` 329 行越线 → 棘轮闸 exit 1 + 连锁红 | 新立单（**建议下一轮优先**，影响面最大：闸门红会掩盖后续一切「闸是否绿」的判断） |
| **R127-C3**（新立）其余 10 个历史脚本仍裸 `process.cwd()` | 新立单（低风险，一次性脚本） |
| **R127-C4**（新立）`r124-probe-tighten-reason`③ / `gate-root-resolve`④ 与全局闸状态耦合 | 新立单（判据解耦） |
| R126-C3（R124-C2 条目失实） | 需报告人裁决，未动 |
| R126-C2（判据塔 L2/L3 未接线） | 既有欠账，未动 |
| R125-C3（审计 `root` 记法） | 未动（低风险） |
| R124-C2 | 条目失实（见 R126-C3），未动 |
| R120-C3（drift 25 条未重锚） | 需人裁决，未动 |
| R84-C1（ADR-023 契约变更） | 需人决策，未动 |
| R83-C5 / R98-C2 / R99-C2 / R100-C2 | 授权类，未动（本轮只做 1 张单） |
| R119-C2/C3 等 | 需人裁决 / 可关闭，未动 |
| `.self-upgrade/backlog.json` | 写白名单外 → 记录方落 |
| 既有红 25 条 | 基线豁免，本轮未引入新红 |

**下一轮建议**：`R127-C2`（基线漂移：棘轮闸红 + 连锁红）—— 影响面最大，闸门红不除，后续所有「探针 pass=true」类判据都会假红/假绿。

## ⑧ 自检读数

| 项 | 读数 |
|---|---|
| 本轮选单数 / 变更单数 | 1 / 1（修复，批量同构 N=4） |
| 四步齐全 | ✅ 判据/红 → 实现到绿 → 自用验用 → 对账 |
| 红→绿 | ✅ exit 1（4 failed / 1 passed）→ 5 passed / exit 0 |
| 破坏夹具 | ✅ 3/3 KILLED，无 FIXTURE-ERROR |
| 自用探针 | ✅ 5/5 pass=true，真实清单字节不变 |
| 本轮引入的红 | **0** 条 |
| typecheck | ✅ exit 0 |
| 行数棘轮 | ⚠️ exit 1（**基线既有红**，非本轮引入；已另立 R127-C2） |
| 本轮新红 | **0**（+5 passed；全量红名单改前改后逐条一致） |
| 既有红 | 25 条 / 15 文件（基线豁免；与轮 126 记录的 8 条不一致 → 基线漂移已登记） |
| 写范围合规 | ✅ 仅 `docs/review/`、`server/tests/` |
| 真实 baseline 未被碰 | ✅ `git diff HEAD -- scripts/file-size-baseline.json` 为空 |
| 精确路径提交 | ✅ `d9438e7`，暂存区 = 本轮 20 文件，无既有脏文件（`scripts/reanchor-baseline.mjs`、`scripts/start-dual-codelens.ps1` 等既有改动未携带） |
| 判据塔 | L0 pass / L1 pass / L2 unexec / L3 unexec；available 2/2，RunVerdict=pass |
| 账本同步 | 轮次记录 + 对账表已备；`CAPABILITY-LEDGER.md` 白名单外 → 记录方合并 |
| WIP | 1（串行）→ 本轮 1 单，已绿 |

**未完成项（如实标注）**：`CAPABILITY-LEDGER.md` 未直改（白名单外）→ 记录方合并；`RSI-REVIEW-LOG-NEW.md` 未直读/直追加（840KB > 500KB）→ 合并节已备于本文件；L2/L3 层 unexec（无评估器接线），**未判 pass**；backlog 条目状态未直改（`.self-upgrade/` 白名单外）；**基线漂移（棘轮闸红）未修**，另立 `R127-C2`；`R127-C4` 的两条旧判据未改（不属本单范围）；本轮执行环境一度出现 **node 子进程 stdout 被吞**（exit 码正常、stdout 恒空），已改用文件留痕取证，未影响判据真实性（所有读数均来自落盘文件）。

token 账：本轮 prompt=由宿主提供（Agent 不可见） / completion=由宿主提供（Agent 不可见）（按 §15.2，不估算、不编造）。

---

## 合并节（供 RSI-REVIEW-LOG-NEW.md 追加）

## 轮 127 · 自用探针根解析 · 自主 RSI（backlog 择优）· 20 轮任务第 2/20 轮

### ① 诊断
- 裸奔清单：R127-A1｜`docs/review/_r124_dogfood.mjs` 等 4 个探针 `const ROOT = process.cwd()`｜cwd≠仓库根时 ENOENT 崩溃、自用验用跑不成｜风险：验用回路在 CI 下无效｜修复方向：锚定脚本位置 + 保留 `--root=`。
- 闸三问：R127-A1 → 判据=5 单测+3 变异体；闸门=行数棘轮闸+调用方回归；账本=round127 记录+对账表。
- 基线漂移：开工实测棘轮闸 exit 1（`defect-registrar.ts` 329 行越线）、既有红 25 条，与轮 126 记录（exit 0 / 8 条）不一致 → 另立 R127-C2。

### ② 变更单
R127-C1｜修复（批量同构 N=4）｜backlog R126-C4｜4 个探针根解析｜5 判据红→绿 + 3/3 KILLED + 自用 5/5｜状态：验收绿

### ③ 执行
- 修复：4 探针统一 `ROOT = --root= 覆盖 || resolve(HERE,'../..')`（与 `gate-root.mjs` 同口径）。
- 新增判据 `server/tests/probe-root-anchor.test.ts`（5 条：①不再裸 cwd ②③非常规 cwd 读数自洽 ④常规入口不变 ⑤--root= 覆盖仍生效）。
- 判据口径注意：不断言探针整体 `pass=true`（会透传真实闸的既有红），断言**每条读数自洽 + 真实清单字节不变**。

### ④ 验收
- typecheck ✓ exit 0；靶区 5 passed ✓；破坏夹具 3/3 KILLED ✓；自用探针 5/5 pass=true ✓；真实 baseline 字节不变 ✓。
- 全量：4663 tests / 4636 passed / 25 failed / 2 pending —— 红名单与开工基线逐条一致，**本轮新红 0**。
- 棘轮闸 exit 1 为基线既有红（R127-C2）。
- 账本更新：轮次记录 + 对账表已备；`CAPABILITY-LEDGER.md` 白名单外由记录方合并。

### 跨轮对账表（本轮追加行）
| 编号 | 所属轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R127-C1 | 127 | 修复 | 裸奔（R126-C4） | 4 探针根解析锚定脚本位置 + 5 判据 + 3 变异体 | —（非新功能；自用验用 5/5） | 验收绿 |
