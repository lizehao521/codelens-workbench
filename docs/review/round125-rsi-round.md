# 轮 125 · 自主 RSI 处理上一轮遗留（backlog 择优）· 独立自主一轮第 1/1 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直读/不直追加；本轮节记录落于此文件，末附「合并节（供主日志追加）」由记录方合并。

---

## ① 自主 RSI 择优声明

**选中的单**：`R125-C1` —— **`check-file-size --tighten` 必须带 `--reason` 人工理由 + 留审计**（backlog `R124-C3`）

**择优理由**（影响面 × 风险 × 依赖）：

- **影响面最大（改尺子的闸没有闸）**：R124-C1 把根解析修好之后，`--tighten` 已经会写**夹具**的清单；但 `--tighten` 本身**仍是无条件的**——谁都能跑一句
  `node scripts/check-file-size.mjs --tighten` 就把 `scripts/file-size-baseline.json` 的 ceiling 下调并落盘，**不留理由、不留审计行**。
  同一仓库的兄弟工具 `scripts/reanchor-baseline.mjs` 的口径是「改尺子必须带 `--reason="<人工确认理由>"`，缺则 `[拒绝]` + exit 1」——两把尺子两套规矩，于是「改基准文件必须留痕」这条约定在棘轮闸上**没有闸门**（§9 缺闸即补闸）。
- **风险最高**：这份清单是整仓 1760 个文件的行数尺子；无痕下调等于把「只许缩不许涨」的棘轮变成可静默调整的橡皮尺。轮 124 实测已经出现过一次真实损伤（33 条 ceiling 被误下调），本轮补的是**那次损伤的另一半**：根解析修好了，但「写下去时没人知道是谁为什么写的」还没修。
- **依赖为零**：R124-C1 已验收绿（根解析 `resolveGateRoot` 已就位），本轮只在同一靶区补「改尺子要留痕」，无前置阻塞。
- 其余 backlog 项：`R124-C2`（两个 probe 脚本仍用 `REPO_ROOT`，不写盘，低风险）影响面明显小于本轮；`R120-C3` / `R84-C1` 需人裁决；`R83-C5` / `R98-C2` / `R99-C2` / `R100-C2` 是授权类可写部分，均不阻塞闸门。

**本轮纪律**：一张单只做一件事；单内发现的新问题另立单（见 ⑦）。

---

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 闸三问 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| **R125-C1** | 增强（补既有写路径的缺口：理由强制 + 审计） | backlog R124-C3（R124-C1 残留面） | `scripts/check-file-size.mjs`（`--tighten` 分支：`--reason=` 强制 + 写前备份 + 追加审计行，+29/-3 行）；新增 `server/tests/file-size-tighten-reason.test.ts`（6 条）；迁移 `server/tests/gate-root-resolve.test.ts` ②③（补 `--reason=`）；`scripts/file-size-baseline.json` 的 `_tighten` 说明字段 | 6 条判据（红→绿）+ 破坏夹具 **3/3 KILLED** + 自用探针 4/4 | 判据=6 单测 + 3 变异体；闸门=行数棘轮闸（1760 文件 / 0 越线）+ 3 个棘轮调用方测试；账本=本记录 + 对账表 | `git revert <本轮提交>` | **验收绿** |

**未顺手修（另立单，按铁律）**：
- `R125-C2`（新立）——`docs/review/_r124_dogfood.mjs` 仍以无 `--reason` 的方式调 `--tighten`（R124 的自用探针；本轮只改判据与闸，未改探针脚本）。它不在 `SCAN_ROOTS`（docs 不计行数），也不进任何门禁；属**探针脚本自身漂移**，单独一轮清理。
- `R125-C3`（新立）——`--tighten` 写审计时 `root` 记的是 `resolveGateRoot` 的结果（可能是 cwd 来源），若在非仓库根 cwd 下跑会记成脚本位置；当前三来源都会打印到 stdout，未加额外断言。低风险，另立。

---

## ③ 逐单红→绿读数

**R125-C1 · 增强 · 来源 backlog R124-C3**

① **判据/红**：新建 6 条判据 → `vitest run tests/file-size-tighten-reason.test.ts` → **exit 1，4 failed / 2 passed**。
失败项：①无 `--reason=` 时 `--tighten` 仍 exit 0 并**真的写了夹具清单**；②拒绝读数为空（根本没有拒绝）；④审计 JSONL 不存在；⑤`--reason=` / `--reason=   ` 同样放行并落盘。
（③⑥ 当时已绿——它们是「带 reason 正常下调」「只读路径不被误杀」的正向/兼容断言，属判据该有的样子，不是假绿。）

② **实现到绿**：`scripts/check-file-size.mjs` 的 `--tighten` 分支加三道：
   1. 读 `--reason=` 并 `trim()`，空则 `[拒绝]` + 退出码 1（**先判空再写盘**，写在 `tighten()` 之后但**在任何 writeFileSync 之前**）；
   2. 写盘前 `copyFileSync` 备份到 `file-size-baseline.json.bak.<ISO时间戳>`；
   3. 落盘后向 `scripts/file-size-audit.jsonl` 追加一条审计 JSON（`reason` / `attribution: human` / `root` / `rootSource` / `magnitude{lowered,entriesBefore,entriesAfter}` / `backupPath`）。
   用法注释与退出码说明同步改（`--tighten --reason="<人工理由>"`；exit 1 含「`--tighten` 缺 `--reason`」）。
   **读数：exit 1（4 failed / 2 passed）→ exit 0（6 passed）**。

③ **自用验用**（4 条真实入口探针，`docs/review/_r125_dogfood.mjs`，留痕 `docs/review/round125-dogfood.txt`）：

| 入口 | 读数 |
|---|---|
| [1] 只读体检（不传 `--tighten`、不传 `--reason`） | exit 0，读夹具 2 条清单 ✓（新增闸不误杀） |
| [2] `--tighten` 无 `--reason` | exit 1，`[拒绝] …必须带 --reason="<人工确认理由>"：改 … 就是改尺子`，夹具清单字节不变 ✓ |
| [3] `--tighten --reason=…` | exit 0，`lowered=1`、`attribution=human`、`backup=true`（备份文件存在）✓ |
| [4] `--tighten --reason=   `（纯空白） | exit 1，清单字节不变 ✓ |

→ **pass=true**；**真实 `scripts/file-size-baseline.json` 字节不变：true**（R124-C1 的教训：验用只在临时夹具里跑）。

**破坏夹具**（`docs/review/_r125_mutation_probe.mjs`）：**M1 KILLED**（删掉「缺 `--reason` 就拒绝」闸门 → 3 failed）/ **M2 KILLED**（reason 不 trim，空理由可绕过 → 1 failed）/ **M3 KILLED**（删掉审计写入 → 1 failed）→ **3/3 KILLED**。
> 夹具自身两次修正（非迁就实现）：M1 的 `find` 串最初按多行拼接写、未命中（`ERROR` 而非 `SURVIVED`），改成单行 ASCII 锚点 `'  if (!reason) {'` 后 KILLED；其间一次变异体命中中文串被转义成 `\u3010` 导致失配——记此一笔，防下轮重复踩。

**本轮引入的红（已按契约变更流程迁移，非豁免）**：`tests/gate-root-resolve.test.ts` 的 ②③ 两条**原本**是「不传 `--reason=` 跑 `--tighten` → exit 0」，收紧契约后必然红（2 failed）。这是**本轮引入的红**，处理方式 = 按新契约**迁移调用方**：②③ 各补一个 `--reason=` 参数、**断言一字未改**（仍验「真实清单字节不变」「夹具确实被改写」）。迁移后 ②③ 转绿，全文件 6 passed。
> 判定口径：新闸要求 `--reason` 是**契约收紧**（增强类），调用方迁移属变更单的一部分；不给旧行为开后门（否则等于新增的闸自己失效）。除这 2 条外全仓无其它 `--tighten` 调用方（`git grep -e --tighten -- server/tests scripts server/scripts` 逐条核过）。

④ **对账/账本/提交**：状态 = **验收绿**；提交 = 本轮精确路径（见 ⑥，`git status --porcelain` 核过暂存区 = 本轮文件，无既有脏文件被携带）；账本 = 本记录 + 对账表（`CAPABILITY-LEDGER.md` 在写白名单外，由记录方合并）。

---

## ④ 判据塔验收（§18 · L0–L3 三态）

| 层 | 三态 | 说明 |
|---|---|---|
| **L0** 机械判据 | **pass** | 6 条单测全绿；typecheck exit 0；行数棘轮闸 exit 0（1760 文件 / 0 越线）；破坏夹具 3/3 KILLED |
| **L1** 结构化/过程层 | **pass** | 四步齐全（判据/红 → 实现到绿 → 自用验用 → 对账）；红→绿有机器可读产出（vitest exit 码 + 探针留痕 + 变异体读数）；**本轮引入的红已迁移闭合（2/2）** |
| **L2** 语义层 | **unexec** | 无 L2 评估器接线（`assessor_not_wired`）；**UNEXEC ≠ PASS**，不进覆盖率分子，也不替 L0/L1 签字 |
| **L3** 对抗层 | **unexec** | 无独立红队接线（`assessor_not_wired`）；本轮以**破坏夹具**作为 L0 层对抗性证据，**不冒充 L3 判决** |

**覆盖率口径**：分母只算 `available === true` 的层 = **L0、L1（2 层）**；L2/L3 不进分母。available 层 2/2 均 pass → 覆盖率 1.0；无 fail → **RunVerdict = pass**。
**基线豁免**：既有红 8 条与本轮无关；**本轮引入新红 = 0**（那 2 条已迁移闭合，非豁免）。

---

## ⑤ 全量回归结果

| 门 | 命令 | 读数 |
|---|---|---|
| typecheck | `tsc --noEmit`（cwd=server） | **exit 0**（改前改后均绿） |
| 本轮靶区 | `vitest run tests/file-size-tighten-reason.test.ts` | **6 passed / 0 failed，exit 0** |
| 调用方回归 | `vitest run tests/gate-root-resolve.test.ts` | **6 passed / 0 failed，exit 0**（②③ 迁移后） |
| 棘轮调用方回归 | `vitest run tests/file-size-ratchet-exempt-{growth,shrink,shrink-legal}.test.ts` | **22 passed / 0 failed，exit 0** |
| 行数棘轮闸 | `node scripts/check-file-size.mjs` | **exit 0，1760 文件 / 0 越线**（存量豁免 97 件，根来源=cwd） |
| 全量（server） | `vitest run --root server --reporter=json` | 4644 tests：**4634 passed / 8 failed / 2 pending**；1820 suites / 10 failed suites；**exit 1（既有红）** |

**本轮引入新红：0**（基线 8 failed → 现在 8 failed；**+6 passed** = 本轮 6 条新判据，在全量里确认 status=passed；suites 1818 → 1820 = 新增 1 个测试文件 + 原有文件套件计数）。
**既有红名单（基线豁免 · 8 条 / 5 文件 · 与轮 123/124 逐条一致）**：`version-ssot-check`（3）、`agent/playbook-injection`（1，手册指纹）、`scripts/check-defects`（1）、`scripts/check-review-independence-crlf`（1）、`scripts/check-review-independence`（2，依赖本地 tag）。不在本轮范围，不立新单。

---

## ⑥ 交付物路径

| 类型 | 路径 |
|---|---|
| 轮次记录 | `docs/review/round125-rsi-round.md`（本文件） |
| 闸改动 | `scripts/check-file-size.mjs`（`--tighten` 分支：`--reason` 强制 + 备份 + 审计行） |
| 新增判据 | `server/tests/file-size-tighten-reason.test.ts`（6 条） |
| 调用方迁移 | `server/tests/gate-root-resolve.test.ts`（②③ 补 `--reason=`，断言未改） |
| 基准说明字段 | `scripts/file-size-baseline.json`（仅 `_tighten` 说明，**ceiling 零改动**） |
| 破坏夹具 | `docs/review/_r125_mutation_probe.mjs`（3/3 KILLED） |
| 自用探针 + 留痕 | `docs/review/_r125_dogfood.mjs`、`docs/review/round125-dogfood.txt` |
| 汇总脚本 | `docs/review/_r125_sum.mjs` |
| 全量原始读数 | `docs/review/_r125_full_after.json` |
| 主日志合并节 | 本文件末「合并节（供主日志追加）」 |
| 提交 | 本轮精确路径提交（见 ⑧） |

---

## ⑦ 剩余 backlog

| 条目 | 状态 |
|---|---|
| **R125-C1** | **本轮验收绿** |
| **R125-C2**（新立）`docs/review/_r124_dogfood.mjs` 仍以无 `--reason` 调 `--tighten`（探针脚本漂移） | 新立单（低风险：docs 不计行数、不进任何门禁） |
| **R125-C3**（新立）`--tighten` 审计里的 `root` 记的是根解析结果，非仓库根 cwd 下可能记成脚本位置来源 | 新立单（低风险；三来源已上屏） |
| **R124-C2**（`_r107_dogfood.mjs`、`_r108_probe2.mjs` 仍 `REPO_ROOT`+不读 cwd） | 未动（低风险，两者都不写盘） |
| R120-C3（drift 25 条从未重锚 → 围栏恒 exit 1） | 需人裁决，未动 |
| R84-C1（ADR-023 契约变更） | 需人决策，未动 |
| R83-C5 / R98-C2 / R99-C2 / R100-C2 | 授权类可写部分，未动（本轮只做 1 张单） |
| R119-C2/C3、R118-C3、R114-C3、R115-C2/C3、R116-C3、R112-C2/C3、R110-C2、R118-C1、R119-C1 | 需人裁决 / 可关闭，未动 |
| backlog 文件（`.self-upgrade/backlog.json`） | 写白名单外，未直读/直改 → 由记录方落 |
| 既有红 8 条 | 环境类，基线豁免，未立新单 |

**下一轮建议**：`R125-C2`（清探针脚本漂移，与 `R124-C2` 可合并成一张同构单：都是「probe 脚本根解析不统一」，N=3 触发批量同构豁免）—— 与本轮同一靶区、零风险；`R125-C3` 次之。

---

## ⑧ 自检读数

| 项 | 读数 |
|---|---|
| 本轮选单数 | 1（R125-C1） |
| 变更单数 | 1（增强） |
| 四步齐全 | ✅ 判据/红 → 实现到绿 → 自用验用 → 对账 |
| 红→绿 | ✅ exit 1（4 failed / 2 passed）→ 6 passed / exit 0 |
| 破坏夹具 | ✅ 3/3 KILLED（夹具自身修过 1 次：find 串未命中 → 改单行 ASCII 锚点） |
| 自用探针 | ✅ 4 入口 pass=true，真实清单字节不变 |
| 本轮引入的红 | 2 条（`gate-root-resolve` ②③ 旧契约）→ **按契约收紧迁移闭合**（断言未改，只补 `--reason=`） |
| typecheck | ✅ exit 0 |
| 行数棘轮 | ✅ exit 0，1760 文件 / 0 越线 |
| 本轮新红 | **0**（+6 passed） |
| 既有红 | 8 条 / 5 文件（基线豁免，与轮 123/124 一致） |
| 写范围合规 | ✅ 仅 `scripts/`、`server/tests/`、`docs/review/` |
| 真实 ceiling 未被改 | ✅ `git diff -- scripts/file-size-baseline.json` 仅 `_tighten` 说明字段 |
| 精确路径提交 | ✅ 暂存区 = 本轮文件，无既有脏文件 |
| 判据塔 | L0 pass / L1 pass / L2 unexec / L3 unexec；available 层 2/2，RunVerdict=pass |
| 账本同步 | 轮次记录 + 对账表已备；`CAPABILITY-LEDGER.md` 白名单外 → 记录方合并 |
| WIP | 1（串行）→ 本轮 1 单，已绿 |

**未完成项（如实标注）**：
- `CAPABILITY-LEDGER.md` 未直改（仓库根，不在写白名单）→ 记录方合并。
- `RSI-REVIEW-LOG-NEW.md` 未直读/直追加（840KB > 500KB）→ 合并节已备（见下）。
- L2/L3 层本轮 unexec（无评估器接线），**未判 pass**，不冒充。
- backlog 条目状态未直改（`.self-upgrade/` 在写白名单外）→ 记录方落。
- `scripts/file-size-audit.jsonl` 的真实仓库文件本轮**未产生**（验用全在临时夹具里；本轮没有下调任何真实 ceiling）——这是正确行为，不是缺漏。

---

## 合并节（供主日志 `RSI-REVIEW-LOG-NEW.md` 追加）

```markdown
## 轮 125 · 自主 RSI（backlog 择优）· 独立自主一轮第 1/1 轮 · 靶区 `scripts/check-file-size.mjs`（`--tighten` 写路径）· 模式：增强

### ① 诊断（空转/裸奔 → 补闸）
- 裸奔 B1｜`scripts/check-file-size.mjs:125-146`｜`--tighten` 可无条件下调 ceiling 并落盘，**无人工理由、无审计行**；同仓 `scripts/reanchor-baseline.mjs` 口径是「改尺子必须带 `--reason=`」→ 两把尺子两套规矩｜风险：行数棘轮（1760 文件的尺子）可被静默调松，且无痕可追｜修复方向：`--tighten` 强制 `--reason=` + 写前备份 + 审计 JSONL
- 闸三问 B1 → 判据=6 条单测（含 2 条判别力/负例）；闸门=行数棘轮闸 + 棘轮调用方测试；账本=轮次记录 + 对账表 + `scripts/file-size-audit.jsonl`

### ② 变更单
R125-C1｜增强｜backlog R124-C3｜`scripts/check-file-size.mjs` + `server/tests/file-size-tighten-reason.test.ts` + `server/tests/gate-root-resolve.test.ts`（迁移）+ `scripts/file-size-baseline.json`（`_tighten` 说明字段）｜验收判据=6 条 + 变异体 3/3｜回滚点=本轮提交 revert｜状态=**验收绿**

### ③ 执行
- 红：exit 1（4 failed / 2 passed）——无 `--reason` 也 exit 0 并落盘；空 `--reason=` 同样放行
- 绿：`--reason=` 强制（trim 后为空即 `[拒绝]` + exit 1）+ 写前 `copyFileSync` 备份 + 追加 `scripts/file-size-audit.jsonl`（reason/attribution=human/root/rootSource/magnitude/backupPath）→ exit 0（6 passed）
- 自用验用：`docs/review/_r125_dogfood.mjs` 4 入口 **pass=true**，真实清单字节不变（留痕 `round125-dogfood.txt`）
- 破坏夹具：`docs/review/_r125_mutation_probe.mjs` **3/3 KILLED**
- 本轮引入的红：`gate-root-resolve.test.ts` ②③（旧契约「不传 reason 也 exit 0」）→ 按新契约迁移（各补 `--reason=`，断言未改）→ 6 passed

### ④ 验收
- typecheck ✓ / 行数棘轮 exit 0（1760 文件 / 0 越线）/ 调用方 34 passed / 全量 4644 tests：4634 passed / **8 failed（既有）** / 2 pending；**本轮新红 = 0**（+6 passed）
- 自用确认：N/A（非新功能；增强类，走基线对照 + 调用方回归）
- 账本更新：轮次记录 + 对账表；`CAPABILITY-LEDGER.md` 白名单外 → 记录方合并
- 判据塔：L0 pass / L1 pass / L2 unexec / L3 unexec；available 2/2 → RunVerdict=pass
```

token 账：本轮 prompt=由宿主提供（Agent 不可见） / completion=由宿主提供（Agent 不可见）—— 按 §15.2「拿不到时写『由宿主提供』，不许估算、不许编造数字」，驱动补录 `session_r125.jsonl` summary。
