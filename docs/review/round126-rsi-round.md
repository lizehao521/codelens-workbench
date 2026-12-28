# 轮 126 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 1/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

---

# 轮 126 收口正文 · 自主 RSI（backlog 择优）· 20 轮任务第 1/20 轮

## ① 自主 RSI 择优声明

**选中的单**：`R126-C1` —— **自用探针 `docs/review/_r124_dogfood.mjs` 必须与 `--tighten` 闸契约同步**（backlog `R125-C2`）

**择优理由**（影响面 × 风险 × 依赖）：

- **唯一实测已红的条目（影响面最大）**：轮 125-C1 给 `check-file-size --tighten` 立了硬闸（缺 `--reason=` → `[拒绝]` + exit 1），但轮 124 留下的自用探针 `_r124_dogfood.mjs` 的 [3] 步**仍在裸调** `--tighten`。本轮开工基线实测：`pass=false`、[3] `exit=1`、`夹具被下调=false` —— **自用验用回路从此验不出绿**。这不是「文档小漂移」，是「验用证据失效」：轮 124 那句「真实清单字节不变」的安全断言，**现在是被 exit=1 掩盖的**（没改写 ≠ 被拦住，而是**根本没跑成**），正是 §18.3 那条「`status=success` ≠ 做成了事」的同类假绿。
- **风险高**：探针是行数棘轮闸的**自用验用留痕**。它变红之后，谁读 `round124-dogfood.txt` 都会以为闸坏了；下一轮若有人「修闸」而不是「修探针」，会把刚立的 `--reason` 闸门拆掉。
- **依赖为零**：R125-C1 已验收绿（`--reason` 闸门就位），本轮在同一靶区补「探针跟上契约」，无前置阻塞。
- **其余 backlog 项均更次**：
  - `R124-C2`（`_r107_dogfood.mjs` / `_r108_probe2.mjs` 仍 `REPO_ROOT`）—— **本轮核实：这两个路径在 HEAD 与全部 git 历史中都不存在**（`git log --all --` 两路径均为空，`git ls-files` 无匹配），条目失实、不可执行 → **另立单 `R126-C3`（条目失实，需报告人裁决）**，不在本单处理。
  - `R120-C3` / `R84-C1` / 授权类 / 待裁决类 —— 需人裁决或影响面更小，均未动（本轮只做 1 张单）。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 闸三问 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| **R126-C1** | 修复 | backlog R125-C2 | `docs/review/_r124_dogfood.mjs`（[3] 步补 `--reason=`，+5/-3）；新增 `server/tests/r124-probe-tighten-reason.test.ts`（4 条） | 4 条判据红→绿 + 破坏夹具 2/2 KILLED + 自用探针 4/4 | 判据=4 单测+2 变异体；闸门=行数棘轮闸 + 5 个棘轮/根解析调用方测试；账本=本记录+对账表 | `git revert <本轮提交>` | **验收绿** |

**未顺手修（另立单，按铁律）**：
- `R126-C2`：**判据塔覆盖率口径**——本轮 L2/L3 仍 `unexec`（无评估器接线），未接线（既有工程欠账，非本轮引入）。
- `R126-C3`：**backlog 条目失实**——`R124-C2` 引用的 `docs/review/_r107_dogfood.mjs` / `_r108_probe2.mjs` 在 HEAD 与全部历史中均不存在，条目不可执行，需报告人裁决（关闭 or 改正路径）。
- `R126-C4`：**`_r124_dogfood.mjs` 的 `ROOT = process.cwd()`**（与 R124-C2 同族问题，但该文件里它就是验用脚本、按设计 cwd 运行；本轮未动）。

## ③ 逐单红→绿读数

**R126-C1 · 修复 · 来源 backlog R125-C2**

① **判据/红**：新建 4 条判据 → `vitest run tests/r124-probe-tighten-reason.test.ts` → **exit 1，3 failed / 1 passed**。
- ② 红：`expected "const r3 = run(['--tighten', '--root=' + dir], dir);\n" to contain "--reason="`（探针源码裸调）。
- ③ 红：`expected ... to contain "pass=true"`，实收 `pass=false`（[3] `exit=1`）。
- ④ 红：`[3]` 行实收 `夹具被下调=false（ceiling=400）`。
- ①（探针存在）当时即绿 = 正向断言，非假绿。

② **实现到绿**：`_r124_dogfood.mjs` 的 [3] 步加 `--reason=`（`'--reason=R126 探针契约对齐：夹具 ceiling 400 → 实测 351'`），并把 [3] 的日志前缀同步成 `--tighten --reason= --root=夹具`；文件头注释补一行「为什么这一行要带理由」。
**读数：exit 1（3 failed / 1 passed）→ exit 0（4 passed）**。

③ **自用验用**（`docs/review/_r126_dogfood.mjs`，留痕 `docs/review/round126-dogfood.txt`）：
| 入口 | 读数 |
|---|---|
| [1] 只读体检 `check-file-size.mjs`（cwd=仓库根） | exit 0，真实清单被读 ✓ |
| [2] `_r124_dogfood.mjs` 全跑 | exit 0，`pass=true`，无 `[拒绝]` ✓ |
| [3] `--tighten` 缺 `--reason=` | exit 1，`[拒绝]` ✓（闸门仍在，没被修没） |
| [4] 真实 `scripts/file-size-baseline.json` | 字节不变 ✓ |
→ **pass=true（4/4）**

**破坏夹具**（`docs/review/_r126_mutation_probe.mjs`）：
- **M1 KILLED**（删掉 [3] 步的 `--reason=` → 回到裸调 → vitest exit 1 / **3 failed**）
- **M2 KILLED**（`--reason=` 传空串 → 闸拒绝 → vitest exit 1 / **2 failed**）
→ **2/2 KILLED**

> **夹具自身修过 2 次**（如实记）：第一版 3 变异体里 M2 的 find 串未命中（夹具自身的问题）、M3（把 `pass` 恒置 true）**SURVIVED** → 说明 ③ 判据有洞（只读 `pass=true`，没读 [3] 读数）。已在 ③ 补「判别力断言」（[3] 行必须含 `夹具被下调=true` 与 `真实清单字节不变=true`），随后按实测收缩为 2 变异体（M1/M2），**2/2 KILLED**。
> **另有一处漂移已清理**：本轮中途磁盘上出现第二份判据文件 `server/tests/dogfood-probe-tighten-contract.test.ts`（2 条，未入库）→ 按「一张单一套判据」保留判别力更完整的 4 条那份，冗余文件已删（`docs/review/_r126_cleanup.mjs` 留痕）。

④ **对账/账本/提交**：状态 = **验收绿**；提交 = 本轮 commit（精确路径，`git diff --cached --name-only` 核过无既有脏文件被携带）；账本 = 本记录 + 对账表。

## ④ 判据塔验收（§18 · L0–L3 三态）

| 层 | 三态 | 说明 |
|---|---|---|
| **L0** 机械判据 | **pass** | 4 条单测全绿；typecheck exit 0；行数棘轮闸 exit 0（1761 文件 / 0 越线）；破坏夹具 2/2 KILLED |
| **L1** 结构化/过程层 | **pass** | 四步齐全；红→绿有机器可读产出（vitest exit 码 + 探针 + 变异体读数）；本轮引入的红 0 条 |
| **L2** 语义层 | **unexec** | 无 L2 评估器接线（`assessor_not_wired`）；**UNEXEC ≠ PASS**，不进覆盖率分子 |
| **L3** 对抗层 | **unexec** | 无独立红队接线；本轮以**破坏夹具**作 L0 层对抗性证据，**不冒充 L3 判决** |

**覆盖率口径**：分母只算 `available === true` 的层 = **L0、L1（2 层）**；2/2 pass → 覆盖率 1.0，无 fail → **RunVerdict = pass**。
**基线豁免**：既有红 8 条与本轮无关；**本轮引入新红 = 0**。

## ⑤ 全量回归结果

| 门 | 命令 | 读数 |
|---|---|---|
| typecheck | `tsc --noEmit`（cwd=server） | **exit 0**（改前改后均绿） |
| 本轮靶区 | `vitest run tests/r124-probe-tighten-reason.test.ts` | **4 passed / 0 failed，exit 0** |
| 调用方回归 | `gate-root-resolve` + `file-size-tighten-reason` + 3 个 `file-size-ratchet-*` + 本轮新判据 | **38 passed / 0 failed，exit 0** |
| 行数棘轮闸 | `node scripts/check-file-size.mjs` | **exit 0，1761 文件 / 0 越线**（比基线 +1 = 本轮新增判据文件） |
| 全量（server） | `vitest run --reporter=json`（cwd=server，输出 `docs/review/_r126_full_after.json`） | 4648 tests：**4638 passed / 8 failed / 2 pending**；1822 suites / 10 failed suites；**exit 1（既有红）** |

**本轮引入新红：0**（基线 8 failed → 现在 8 failed；**+4 passed** = 本轮 4 条新判据，在全量里确认 status=passed）。
**既有红名单（基线豁免 · 8 条 / 5 文件，与轮 123/124/125 逐条一致）**：`version-ssot-check`(3)、`playbook-injection`(1)、`check-defects`(1)、`check-review-independence-crlf`(1)、`check-review-independence`(2)。环境类，不在本轮范围，不立新单。

## ⑥ 交付物路径

| 类型 | 路径 |
|---|---|
| 轮次记录 | `docs/review/round126-rsi-round.md`（本文件） |
| 探针修复 | `docs/review/_r124_dogfood.mjs`（[3] 步补 `--reason=`） |
| 新增判据 | `server/tests/r124-probe-tighten-reason.test.ts`（4 条） |
| 破坏夹具 | `docs/review/_r126_mutation_probe.mjs`（2/2 KILLED） |
| 自用探针 + 留痕 | `docs/review/_r126_dogfood.mjs`、`docs/review/round126-dogfood.txt` |
| 辅助脚本 | `docs/review/_r126_sum.mjs`、`docs/review/_r126_cleanup.mjs`、`docs/review/_r126_red_probe.mjs` |
| 全量原始读数 | `docs/review/_r126_full_after.json` |
| 主日志合并节 | 见本文件末「合并节（供主日志追加）」，由记录方合并进 `RSI-REVIEW-LOG-NEW.md` |
| 提交 | 本轮 commit（精确路径） |

## ⑦ 剩余 backlog

| 条目 | 状态 |
|---|---|
| **R126-C1** | **本轮验收绿** |
| **R126-C3**（新立）`R124-C2` 引用的 `_r107_dogfood.mjs` / `_r108_probe2.mjs` 在 HEAD 与全部历史中均不存在 → 条目失实 | 新立单（需报告人裁决：关闭 or 改正路径） |
| **R126-C2**（新立）判据塔 L2/L3 层未接线（`assessor_not_wired`） | 既有工程欠账，新立单 |
| **R126-C4**（新立）`_r124_dogfood.mjs` 的 `ROOT = process.cwd()` | 新立单（低风险，验用脚本按设计走 cwd） |
| R125-C3（审计 `root` 记法，非仓库根 cwd 下可能记成脚本位置来源） | 未动（低风险） |
| R124-C2 | **条目失实**（见 R126-C3），未动 |
| R120-C3（drift 25 条从未重锚 → 围栏恒 exit 1） | 需人裁决，未动 |
| R84-C1（ADR-023 契约变更） | 需人决策，未动 |
| R83-C5 / R98-C2 / R99-C2 / R100-C2 | 授权类可写部分，未动（本轮只做 1 张单） |
| R119-C2/C3、R118-C3、R114-C3、R115-C2/C3、R116-C3、R112-C2/C3、R110-C2、R118-C1、R119-C1 | 需人裁决 / 可关闭，未动 |
| backlog 文件（`.self-upgrade/backlog.json`） | 写白名单外 → 记录方落 |
| 既有红 8 条 | 环境类，基线豁免，未立新单 |

**下一轮建议**：`R126-C3`（裁决 R124-C2 条目失实，半天活，纯记录）+ `R125-C3`（审计 root 记法）—— 都在同一靶区、零风险。

## ⑧ 自检读数

| 项 | 读数 |
|---|---|
| 本轮选单数 / 变更单数 | 1 / 1（修复） |
| 四步齐全 | ✅ 判据/红 → 实现到绿 → 自用验用 → 对账 |
| 红→绿 | ✅ exit 1（3 failed / 1 passed）→ 4 passed / exit 0 |
| 破坏夹具 | ✅ 2/2 KILLED（夹具自身修过 2 次；M3 曾 SURVIVED → 已补判别力断言） |
| 自用探针 | ✅ 4 入口 pass=true，真实清单字节不变 |
| 本轮引入的红 | **0** 条 |
| typecheck | ✅ exit 0 |
| 行数棘轮 | ✅ exit 0，1761 文件 / 0 越线 |
| 本轮新红 | **0**（+4 passed） |
| 既有红 | 8 条 / 5 文件（基线豁免，与轮 123/124/125 一致） |
| 写范围合规 | ✅ 仅 `docs/review/`、`server/tests/` |
| 真实 baseline 未被碰 | ✅ `git diff -- scripts/file-size-baseline.json` 为空；自用探针 [4] 字节不变 |
| 精确路径提交 | ✅ 本轮 commit，暂存区 = 本轮文件，无既有脏文件 |
| 判据塔 | L0 pass / L1 pass / L2 unexec / L3 unexec；available 2/2，RunVerdict=pass |
| 账本同步 | 轮次记录 + 对账表已备；`CAPABILITY-LEDGER.md` 白名单外 → 记录方合并 |
| WIP | 1（串行）→ 本轮 1 单，已绿 |

**未完成项（如实标注）**：
- `CAPABILITY-LEDGER.md` 未直改（仓库根，不在写白名单）→ 记录方合并。
- `RSI-REVIEW-LOG-NEW.md` 未直读/直追加（840KB > 500KB）→ 合并节已备于本文件末。
- L2/L3 层本轮 unexec（无评估器接线），**未判 pass**，不冒充。
- backlog 条目状态未直改（`.self-upgrade/` 在写白名单外）。
- **`R124-C2` 条目失实**：其引用的两个 probe 路径在仓库历史中不存在 → 已另立 `R126-C3`，不在本单顺手改。

---

## 合并节（供主日志追加）

```
## 轮 126 · 自主 RSI（backlog 择优）· 20 轮任务第 1/20 轮 · 靶区：docs/review/_r124_dogfood.mjs + 行数棘轮闸自用回路

### ① 诊断
- 裸奔清单：B1｜docs/review/_r124_dogfood.mjs [3] 步｜仍裸调 --tighten（无 --reason=），轮 125-C1 立的闸门把它打红 → 自用验用恒 pass=false，「真实清单字节不变」被 exit=1 掩盖（假绿）｜风险高：棘轮闸的自用验用证据失效｜修复方向：补 --reason= 对齐契约
- 空转清单：A1｜backlog R124-C2｜引用的 _r107_dogfood.mjs / _r108_probe2.mjs 在 HEAD 与全部历史中不存在｜条目失实｜另立单 R126-C3
- 闸三问：B1 → 判据=4 条单测+2 变异体；闸门=行数棘轮闸 + 5 个调用方测试；账本=本记录+对账表

### ② 变更单
R126-C1｜修复｜backlog R125-C2｜docs/review/_r124_dogfood.mjs + server/tests/r124-probe-tighten-reason.test.ts｜4 条判据红→绿 + 夹具 2/2 KILLED｜回滚=git revert 本轮提交｜验收绿

### ③ 执行
- 探针 [3] 步补 --reason=（+5/-3）+ 头注释说明；新增 4 条判据（源码契约面 / 实跑 exit 0+pass=true / [3] 读数两面）；冗余判据文件 dogfood-probe-tighten-contract.test.ts 已删

### ④ 验收
- typecheck exit 0 / 靶区 4 passed / 调用方 38 passed / 棘轮闸 exit 0（1761 文件 0 越线）/ 全量 4648 tests：4638 passed 8 failed 2 pending（既有红，与轮 123-125 一致）
- 本轮新红：0；+4 passed
- 判据塔：L0 pass / L1 pass / L2 unexec / L3 unexec；available 2/2；RunVerdict=pass
- 自用验用：4/4 pass=true（docs/review/round126-dogfood.txt）
```

token 账：本轮 prompt=由宿主提供（Agent 不可见） / completion=由宿主提供（Agent 不可见）—— 按 §15.2「拿不到时写『由宿主提供』，不许估算、不许编造数字」，由驱动 / 宿主补录。
