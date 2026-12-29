# 轮 125 · 自主 RSI 处理上一轮遗留（backlog 择优）· 独立自主一轮第 1/1 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

Round 125 complete and committed. 收口正文如下。

---

# 轮 125 收口正文 · 自主 RSI（backlog 择优）· 独立自主一轮第 1/1 轮

## ① 自主 RSI 择优声明

**选中的单**：`R125-C1` —— **`check-file-size --tighten` 必须带 `--reason` 人工理由 + 留审计**（backlog `R124-C3`）

**择优理由**（影响面 × 风险 × 依赖）：

- **影响面最大**：R124-C1 把根解析修好后，`--tighten` 已写夹具清单，但它**本身仍是无条件的** —— 任何一句 `node scripts/check-file-size.mjs --tighten` 就把 `scripts/file-size-baseline.json` 的 ceiling 下调并落盘，**不留理由、不留审计行**。而同仓兄弟工具 `scripts/reanchor-baseline.mjs` 的口径是「改尺子必须带 `--reason=`，缺则 `[拒绝]` + exit 1」—— 两把尺子两套规矩，「改基准文件必须留痕」在棘轮闸上**没有闸门**（§9 缺闸即补闸）。
- **风险最高**：这份清单是整仓 1760 文件的行数尺子；无痕下调 = 把「只许缩不许涨」的棘轮变成可静默调松的橡皮尺。轮 124 实测已出现过一次真实损伤（33 条 ceiling 被误下调），本轮补的正是那次损伤的另一半。
- **依赖为零**：R124-C1 已验收绿（`resolveGateRoot` 就位），本轮在同一靶区补「改尺子要留痕」，无前置阻塞。
- 其余 backlog 项影响面均更小或需人裁决（`R124-C2` 两 probe 不写盘；`R120-C3`/`R84-C1` 需人决策；授权类可写部分不阻塞闸门）。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 闸三问 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| **R125-C1** | 增强 | backlog R124-C3 | `scripts/check-file-size.mjs`（`--tighten` 分支 +29/-3）；新增 `server/tests/file-size-tighten-reason.test.ts`（6 条）；迁移 `server/tests/gate-root-resolve.test.ts` ②③；`scripts/file-size-baseline.json` 的 `_tighten` 说明字段 | 6 条判据红→绿 + 破坏夹具 3/3 KILLED + 自用探针 4/4 | 判据=6 单测+3 变异体；闸门=行数棘轮闸 + 3 个棘轮调用方测试；账本=本记录+对账表 | `git revert 676a3a7` | **验收绿** |

**未顺手修（另立单）**：`R125-C2`（`docs/review/_r124_dogfood.mjs` 仍以无 `--reason` 调 `--tighten`，探针脚本漂移，docs 不计行数、不进任何门禁）；`R125-C3`（审计里 `root` 记的是根解析结果，非仓库根 cwd 下可能记成脚本位置来源）。

## ③ 逐单红→绿读数

**R125-C1 · 增强 · 来源 backlog R124-C3**

① **判据/红**：`vitest run tests/file-size-tighten-reason.test.ts` → **exit 1，4 failed / 2 passed**。失败项：①无 `--reason=` 时仍 exit 0 并**真的写了夹具清单**；②无拒绝读数；④审计 JSONL 不存在；⑤空/纯空白 `--reason=` 同样放行落盘。（③⑥ 当时已绿 = 正向/兼容断言，非假绿。）

② **实现到绿**：`--tighten` 分支加三道 —— `--reason=` 读并 `trim()`，空则 `[拒绝]` + exit 1（**在任何写盘之前**）；写盘前 `copyFileSync` 备份 `file-size-baseline.json.bak.<时间戳>`；落盘后追加 `scripts/file-size-audit.jsonl`（`reason` / `attribution: human` / `root` / `rootSource` / `magnitude{lowered,entriesBefore,entriesAfter}` / `backupPath`）。用法注释与退出码说明同步改。**读数：exit 1（4 failed / 2 passed）→ exit 0（6 passed）**。

③ **自用验用**（`docs/review/_r125_dogfood.mjs`，留痕 `docs/review/round125-dogfood.txt`）：[1] 只读体检 exit 0 读夹具 2 条 ✓（新增闸不误杀）；[2] `--tighten` 无 reason → exit 1 + 夹具字节不变 ✓；[3] `--tighten --reason=` → exit 0，`lowered=1` / `attribution=human` / `backup=true` ✓；[4] `--reason=   ` 纯空白 → exit 1 + 字节不变 ✓ → **pass=true**，**真实清单字节不变：true**。

**破坏夹具**（`docs/review/_r125_mutation_probe.mjs`）：**M1 KILLED**（删拒绝闸门 → 3 failed）/ **M2 KILLED**（reason 不 trim → 1 failed）/ **M3 KILLED**（删审计写入 → 1 failed）→ **3/3 KILLED**。（夹具自身修过 1 次：find 串最初多行拼接未命中 → 改单行 ASCII 锚点 `'  if (!reason) {'`。）

**本轮引入的红（按契约收紧迁移，非豁免）**：`gate-root-resolve.test.ts` ②③ 旧断言「不传 `--reason=` 跑 `--tighten` → exit 0」必然红（2 failed）→ 各补一个 `--reason=` 参数、**断言一字未改** → 6 passed。全仓无其它 `--tighten` 调用方（`git grep -e --tighten -- server/tests scripts server/scripts` 逐条核过）。

④ **对账/账本/提交**：状态 = **验收绿**；提交 `676a3a7`（9 文件精确路径，`git diff --cached --name-only` 核过无既有脏文件被携带）；账本 = 本记录 + 对账表。

## ④ 判据塔验收（§18 · L0–L3 三态）

| 层 | 三态 | 说明 |
|---|---|---|
| **L0** 机械判据 | **pass** | 6 单测全绿；typecheck exit 0；棘轮闸 exit 0（1760 文件/0 越线）；破坏夹具 3/3 KILLED |
| **L1** 结构化/过程层 | **pass** | 四步齐全；红→绿有机器可读产出；本轮引入的红 2 条已迁移闭合 |
| **L2** 语义层 | **unexec** | 无 L2 评估器接线（`assessor_not_wired`）；**UNEXEC ≠ PASS**，不进覆盖率分子 |
| **L3** 对抗层 | **unexec** | 无独立红队接线；本轮以破坏夹具作 L0 层对抗证据，**不冒充 L3 判决** |

**覆盖率口径**：分母只算 `available === true` 的层 = **L0、L1（2 层）**；2/2 pass → 覆盖率 1.0，无 fail → **RunVerdict = pass**。**基线豁免**：既有红 8 条与本轮无关；**本轮引入新红 = 0**。

## ⑤ 全量回归结果

| 门 | 命令 | 读数 |
|---|---|---|
| typecheck | `tsc --noEmit`（cwd=server） | **exit 0** |
| 本轮靶区 | `vitest run tests/file-size-tighten-reason.test.ts` | **6 passed / 0 failed** |
| 调用方回归 | `tests/gate-root-resolve.test.ts` + 3 个 `file-size-ratchet-*` | **34 passed / 0 failed** |
| 行数棘轮闸 | `node scripts/check-file-size.mjs` | **exit 0，1760 文件 / 0 越线** |
| 全量（server） | `vitest run --root server --reporter=json` | 4644 tests：**4634 passed / 8 failed / 2 pending**；1820 suites / 10 failed suites；**exit 1（既有红）** |

**本轮引入新红：0**（基线 8 failed → 8 failed；**+6 passed** = 本轮新判据，全量里确认 status=passed）。既有红名单（8 条/5 文件，与轮 123/124 逐条一致）：`version-ssot-check`(3)、`agent/playbook-injection`(1)、`scripts/check-defects`(1)、`scripts/check-review-independence-crlf`(1)、`scripts/check-review-independence`(2)。

## ⑥ 交付物路径

| 类型 | 路径 |
|---|---|
| 轮次记录 | `docs/review/round125-rsi-round.md`（含「合并节（供主日志追加）」） |
| 闸改动 | `scripts/check-file-size.mjs` |
| 新增判据 | `server/tests/file-size-tighten-reason.test.ts`（6 条） |
| 调用方迁移 | `server/tests/gate-root-resolve.test.ts` |
| 基准说明字段 | `scripts/file-size-baseline.json`（仅 `_tighten`，**ceiling 零改动**） |
| 破坏夹具 | `docs/review/_r125_mutation_probe.mjs`（3/3 KILLED） |
| 自用探针 + 留痕 | `docs/review/_r125_dogfood.mjs`、`docs/review/round125-dogfood.txt` |
| 汇总脚本 / 全量读数 | `docs/review/_r125_sum.mjs`、`docs/review/_r125_full_after.json` |
| 提交 | `676a3a7`（9 文件精确路径） |

## ⑦ 剩余 backlog

| 条目 | 状态 |
|---|---|
| **R125-C1** | **本轮验收绿** |
| **R125-C2**（新立）`_r124_dogfood.mjs` 仍无 `--reason` 调 `--tighten` | 新立单（低风险） |
| **R125-C3**（新立）审计 `root` 来源记法 | 新立单（低风险） |
| R124-C2（`_r107_dogfood.mjs`、`_r108_probe2.mjs` 仍 `REPO_ROOT`） | 未动（低风险，不写盘） |
| R120-C3（drift 25 条从未重锚 → 围栏恒 exit 1） | 需人裁决，未动 |
| R84-C1（ADR-023 契约变更） | 需人决策，未动 |
| R83-C5 / R98-C2 / R99-C2 / R100-C2 | 授权类可写部分，未动（本轮只做 1 张单） |
| R119-C2/C3、R118-C3、R114-C3、R115-C2/C3、R116-C3、R112-C2/C3、R110-C2、R118-C1、R119-C1 | 需人裁决 / 可关闭，未动 |
| backlog 文件（`.self-upgrade/backlog.json`） | 写白名单外 → 记录方落 |
| 既有红 8 条 | 环境类，基线豁免，未立新单 |

**下一轮建议**：`R125-C2` + `R124-C2` 合并成一张同构单（「probe 脚本根解析不统一」，N=3 触发批量同构豁免）—— 与本轮同一靶区、零风险。

## ⑧ 自检读数

| 项 | 读数 |
|---|---|
| 本轮选单数 / 变更单数 | 1 / 1（增强） |
| 四步齐全 | ✅ 判据/红 → 实现到绿 → 自用验用 → 对账 |
| 红→绿 | ✅ exit 1（4 failed / 2 passed）→ 6 passed / exit 0 |
| 破坏夹具 | ✅ 3/3 KILLED（夹具自身修过 1 次） |
| 自用探针 | ✅ 4 入口 pass=true，真实清单字节不变 |
| 本轮引入的红 | 2 条（`gate-root-resolve` ②③ 旧契约）→ **按契约收紧迁移闭合**（断言未改） |
| typecheck | ✅ exit 0 |
| 行数棘轮 | ✅ exit 0，1760 文件 / 0 越线 |
| 本轮新红 | **0**（+6 passed） |
| 既有红 | 8 条 / 5 文件（基线豁免，与轮 123/124 一致） |
| 写范围合规 | ✅ 仅 `scripts/`、`server/tests/`、`docs/review/` |
| 真实 ceiling 未被改 | ✅ `git diff -- scripts/file-size-baseline.json` 仅 `_tighten` 说明字段 |
| 精确路径提交 | ✅ `676a3a7`，暂存区 = 本轮 9 文件，无既有脏文件 |
| 判据塔 | L0 pass / L1 pass / L2 unexec / L3 unexec；available 2/2，RunVerdict=pass |
| 账本同步 | 轮次记录 + 对账表已备；`CAPABILITY-LEDGER.md` 白名单外 → 记录方合并 |
| WIP | 1（串行）→ 本轮 1 单，已绿 |

**未完成项（如实标注）**：`CAPABILITY-LEDGER.md` 未直改（白名单外）→ 记录方合并；`RSI-REVIEW-LOG-NEW.md` 未直读/直追加（840KB > 500KB）→ 合并节已备于 `round125-rsi-round.md` 末；L2/L3 层本轮 unexec（无评估器接线），**未判 pass**；backlog 条目状态未直改（`.self-upgrade/` 白名单外）；真实仓库 `scripts/file-size-audit.jsonl` 本轮**未产生**（验用全在临时夹具里，本轮未下调任何真实 ceiling）—— 正确行为，非缺漏。

token 账：本轮 prompt=4037653 / completion=22148（来源：session_r125.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。