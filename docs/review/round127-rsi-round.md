# 轮 127 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 1/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

最终提交 `c8405d2`（amend 后）。轮 127 完成。

---

# 轮 127 收口正文 · 自主 RSI（backlog 择优）· 20 轮任务第 2/20 轮

## ① 自主 RSI 择优声明

**选中的单**：`R127-C1` —— **自用探针根解析必须锚定脚本位置**（backlog `R126-C4`）

**择优理由**（影响面 × 风险 × 依赖）：
- **实测已红、且是「验用跑不成」型**：开工实测 `cwd=server` 下跑 `_r124_dogfood.mjs` → **exit 1，stdout 为空，`node:fs` ENOENT 直接抛**。自用验用回路在非常规 cwd（CI 多在 `server/` 下跑）**根本没跑起来**——比轮 126 修的「探针被 exit=1 掩盖」更彻底：这次连读数都没有。
- **同源性**：R124-C1 修过**闸侧**根解析（`--root= > cwd > 脚本位置`），但**探针侧**另写了一套 `process.cwd()`——探针与闸各算各的根，是同一缺陷的另一半面。
- **依赖为零 + 同构批量**：扫描实测 14 个 `docs/review/*.mjs` 用裸 `process.cwd()`，其中 4 个属同一探针族，按 §5.5 **批量同构豁免（N≥3）**合并为 1 张单，共用一次判据与一次自用验用。其余 10 个历史一次性脚本**未顺手改**，另立 `R127-C3`。
- 其余 backlog：`R126-C3`/`R120-C3`/`R84-C1` 需人裁决；`R126-C2` 是既有欠账非红闸门；`R125-C3` 影响面更小留待下轮。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 闸三问 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| **R127-C1** | 修复（批量同构 N=4） | backlog R126-C4 | `_r124_dogfood.mjs`、`_r126_dogfood.mjs`、`_r126_sum.mjs`、`_r126_cleanup.mjs`；新增 `server/tests/probe-root-anchor.test.ts`（5 条） | 5 判据红→绿 + 3/3 KILLED + 自用 5/5 | 判据=5 单测+3 变异体；闸门=棘轮闸+调用方回归；账本=记录+对账表 | `git revert c8405d2` | **验收绿** |

**另立单**：`R127-C2`（基线漂移：`defect-registrar.ts` 329 行越线 → 棘轮闸 exit 1 + 连锁红）、`R127-C3`（其余 10 个历史脚本仍裸 cwd）、`R127-C4`（`r124-probe-tighten-reason`③/`gate-root-resolve`④ 与全局闸状态耦合）。

## ③ 逐单红→绿读数

**① 判据/红**：`probe-root-anchor.test.ts` → **exit 1，4 failed / 1 passed**（①裸 cwd、②③非常规 cwd ENOENT、⑤`--root=` 也救不回来；④当时即绿 = 正向基线断言）。

**② 实现到绿**：4 探针统一 `ROOT = --root= 覆盖 || resolve(HERE,'../..')`（与 `gate-root.mjs` 同语义，契约不变只换默认根来源）。**读数：exit 1（4 failed）→ exit 0（5 passed）**。

**③ 自用验用**（`round127-dogfood.txt`）：[1] 常规入口读数自洽 ✓｜[2] cwd=server 读数自洽 ✓（改前崩溃）｜[3] `--root=` 覆盖 ✓｜[4] `_r126` 跑完不崩 ✓｜[5] 真实清单字节不变 ✓ → **pass=true（5/5）**。

**破坏夹具**：基线 GREEN；**M1 KILLED**（回裸 cwd → ①②⑤红）｜**M2 KILLED**（锚错层 → ②③④⑤红）｜**M3 KILLED**（`_r126` 回裸 cwd → ①③红）→ **3/3 KILLED**，无 FIXTURE-ERROR。

**④ 对账/提交**：验收绿；提交 `c8405d2`（20 文件精确路径）。

## ④ 判据塔验收

| 层 | 三态 | 说明 |
|---|---|---|
| **L0** | **pass** | 5 单测全绿；typecheck exit 0；破坏夹具 3/3 KILLED |
| **L1** | **pass** | 四步齐全；红→绿机器可读；本轮引入红 0 |
| **L2** | **unexec** | `assessor_not_wired`；UNEXEC ≠ PASS |
| **L3** | **unexec** | 无红队接线；破坏夹具不冒充 L3 |

覆盖率分母 = available 2 层（L0/L1），2/2 pass → **RunVerdict = pass**；本轮新红 = 0。

## ⑤ 全量回归结果

| 门 | 读数 |
|---|---|
| typecheck | exit 0 |
| 本轮靶区 | 5 passed / 0 failed |
| 调用方回归 | 两条红经 **git stash 对照证实改前同红**（基线既有红，非本轮引入） |
| 行数棘轮闸 | **exit 1（基线既有红）**：`defect-registrar.ts` 329 行越线 |
| 全量 server | 4663 tests：4636 passed / **25 failed** / 2 pending；红名单与开工基线**逐条一致** |

**本轮引入新红：0**（+5 passed）。**基线漂移已登记**：轮 126 记「exit 0 / 8 条红」，本轮开工实测「exit 1 / 25 条红」，差异主因是 `defect-registrar.ts` 越线连锁 + 环境类红，另立 `R127-C2`。

## ⑥ 交付物路径

- 轮次记录（含合并节）：`docs/review/round127-rsi-round.md`
- 探针修复：`docs/review/_r124_dogfood.mjs`、`_r126_dogfood.mjs`、`_r126_sum.mjs`、`_r126_cleanup.mjs`
- 新增判据：`server/tests/probe-root-anchor.test.ts`
- 破坏夹具/自用探针/留痕：`_r127_mutation_probe.mjs` + `round127-mutation.txt`、`_r127_dogfood.mjs` + `round127-dogfood.txt`
- 读数：`_r127_red2.txt`、`_r127_green3.txt`、`_r127_full_before/after.json`、`_r127_sum_result.txt`、`_r127_baseline_check_tighten.txt`（stash 对照证据）
- 提交：`c8405d2`（20 文件精确路径）

## ⑦ 剩余 backlog

`R127-C2`（**建议下轮优先**：闸门红会掩盖后续一切「闸是否绿」的判断）、`R127-C3`、`R127-C4` 新立；`R126-C3`/`R120-C3`/`R84-C1` 需人裁决；`R126-C2`/`R125-C3` 未动；授权类未动。

## ⑧ 自检读数

四步齐全 ✅｜红→绿 4 failed→5 passed ✅｜破坏夹具 3/3 KILLED ✅｜自用 5/5 ✅｜本轮新红 **0** ✅｜typecheck exit 0 ✅｜棘轮闸 exit 1（**基线既有红，已另立单**）⚠️｜真实 baseline 未被碰 ✅｜精确路径提交 `c8405d2` 无既有脏文件 ✅｜L2/L3 unexec 未判 pass ✅｜`CAPABILITY-LEDGER.md`/backlog 状态白名单外由记录方合并。

**如实标注**：本轮执行环境一度出现 **node 子进程 stdout 被吞**（exit 码正常、stdout 恒空），已改用文件留痕取证，所有读数均来自落盘文件，未影响判据真实性。

token 账：本轮 prompt=6924892 / completion=25545（来源：session_r127.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。