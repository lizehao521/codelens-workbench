# M2 对抗互审 · RSI 轮 128/129 产出代码（snapshot 1，2026-12-31 16:31 UTC+8）

- 审查方式：M2 对抗互审（异结构双审）——A 走「质量入口→语义入口」，B 走「语义入口→质量入口」；两人独立成报告后由记录方交叉比对。
- 审查性质：**只审查**（未改任何被审代码；两份报告分别落在 `review-A.md` / `review-B.md`）。
- 审查对象：`C:\Users\Admin\Desktop\codelens-wt-a`（分支 rsi-a，HEAD `0807a29` = R128-A-C1）工作区未提交改动：
  - `server/src/services/mcp/mcp-path-discipline.ts`（args 的 flag/URL 不再按路径解析）
  - `server/tests/mcp-arg-flags.test.ts`（新增，R129-C1 判据）
  - `server/tests/r122-dogfood-root.test.ts`（新增，R129-C2 判据）
  - `docs/review/_r122_dogfood.mjs`（同步接线字符串 + ROOT 改仓库根）
  - `docs/review/value-check.json`（新增 R129-C1 / R129-C2 三问条目）
- 快照：`snap1-tracked.diff`、`snap1/`（只读副本）。

## 一句话结论

**修的方向对、新测试在旧实现下确实会红（3/3），但本轮提交前有 1 个必须先修的闸门红（价值清单枚举非法 → `check:value` V1 FAIL）与 1 个被自己改坏的破坏夹具（M3 FIXTURE-ERROR），另有探针「假绿」与口径边界未钉。**

## 合并发现（按级别）

| # | 级别 | 位置 | 问题 | 证据 | 来源 |
|---|---|---|---|---|---|
| M1 | **P0** | `docs/review/value-check.json:47` | R129-C1 `alt_cost="中"` 不在 `scripts/check-value.mjs:36` 枚举 `零/低/高` → V1 FAIL | 记录方复跑 `node scripts/check-value.mjs --root=.../codelens-wt-a`：`[FAIL] V1 id=R129-C1: alt_cost 不在枚举 零/低/高` | A+B（A 定 P0，B 定 P1，记录方定 P0） |
| M2 | P1 | `docs/review/_r128_mutation_probe.mjs:82` | R129-C2 改了 `_r122_dogfood.mjs:17` 的 ROOT 行，M3 夹具 `find` 串仍是旧行 → 失配记 `FIXTURE-ERROR`，破坏夹具 3/3 退化 | 记录方核对：夹具字符串为 `: path.join(path.resolve(HERE, '../..'), 'server');`，现行为 `: path.resolve(HERE, '../..');` | A（B 未发现） |
| M3 | P1 | `docs/review/_r122_dogfood.mjs:40,44-46` | 探针复制了一份 `isResolvableArg` 自行复算、只查源码里两个符号字符串 → 真实实现回退时探针仍 PASS（假绿）；`allExist` 对保留的 flag/URL 仍 `existsSync`（配置一加 `--stdio` 探针恒 FAIL）；`cwdIndependent` 死分支且不进 `ok` | 读码 + 实跑：探针输出 JSON 无 `cwdIndependent`；两份规则逐字等价 | A+B |
| M4 | P1 | `server/src/services/mcp/mcp-path-discipline.ts:20-23` | 只认 `scheme://`：`node:fs`/`mailto:`/`data:` 仍被拼成 `<cwd>/...`；与 env 侧 `isPathLike` 口径不一致 | A/B 各自 `node -e` 复算：`node:fs` → `C:\repo\server\node:fs` | A+B |
| M5 | P1 | 同上 `:46` + 测试缺失 | `--path=./x` / `--config=x.json` 这类 flag 内嵌路径被整体豁免（不解析也不报错），且注释仍写旧口径；`mcp-arg-flags.test.ts` 只用例 3 条，未钉空串/`--`/`-`/`./rel`/`../x`/`file://`/`--path=./x`/显式 `cwd`/跨平台 | 复算 + 逐行读测试 | A（B 亦提残留：`@scope/pkg`、子命令、`-config/x.json`、Windows 盘符） |
| M6 | P2 | 账本-证据一致性 | 快照时刻 R129 无 `round129-*` 记录、`RSI-REVIEW-LOG-NEW.md` 无 R128/R129 条目、改动未提交；HEAD 仍是 R128-A-C1 | `git log/status` | B |
| M7 | P2 | `docs/review/_r122_dogfood.mjs:17`；`_r128_mutation_probe.mjs` 类 | `--root=` 语义从「server 目录」改成「仓库根」是破坏性 CLI 变更（旧调用 `--root=<repo>/server` 会 ENOENT）；三重 URL 正则拷贝易漂移 | A/B | A+B |
| M8 | P2 | `docs/review/round124/126-dogfood.txt`、`.self-upgrade/service-audit.jsonl` | 前两者 `M` 只是 EOL/stat 噪声、blob 与 HEAD 相同（非探针刷新）；后者为未跟踪运行时文件 | `git hash-object` 对比等 | A |

## 分歧与交叉比对

- **级别分歧（M1）**：A 判 P0、B 判 P1。记录方实测 `check:value` V1 FAIL（仓库硬闸），按闸门红定 P0。
- **独有发现**：A 发现 `_r128_mutation_probe.mjs` M3 夹具失配（M2）—— 只有一份报告抓到，符合 M2「互审比自审多发现」的预期；B 独有「R129 无 round129 记录/未提交」的账本-证据一致性（M6），A 独有「`--root=` 破坏性变更 + EOL 噪声」（M7/M8）。
- **共识**：新测试判别力成立（`mcp-arg-flags` 旧实现 3/3 红、新实现绿；`r122-dogfood-root` 两例对旧探针红），未抬行数棘轮（基线未改、0 越线），未改受控文件。
- **假绿风险总评**：探针 PASS 目前**不能**证明路径纪律本身没回归（M3），只能证明配置体检过；`r122-dogfood-root` 只钉探针自身。

## 处置建议（只审查，未改动代码；供 A 侧/记录方后续单使用）

1. M1：`alt_cost` 改枚举内值（按 `alt_cost_reason` 语义应为 `高`，或按成本裁决 `低`），重跑 `check:value` 至 V1 PASS。
2. M2：同步 `_r128_mutation_probe.mjs` M3 `find` 串并重跑，确认 3/3 KILLED。
3. M3/M5：探针直接加载真实模块或加行为契约断言；补 `--path=./x`、空串、`--`、`file://`、`node:fs`、显式 `cwd` 等边界用例；`allExist` 只对路径项判存在。
4. M4/M5：明确「URI scheme」边界并单点定义（与 env 侧共用一个判定函数）。
5. M6：收口时补齐 `round129` 记录、日志与独立提交。

## 待续

- CodeLens 仍在执行续跑 3（16:36 时点仍在 `agent.verify test`），快照后继改动（含上述项的修复/新提交）需重新审查 → `m2-r128` 目录按 `snap2/…` 增补。

## 附：snap2 增量核对（2026-12-31 16:42 UTC+8，续跑 3 被「循环调用检测」中止时）

- 状态：所有改动**已 `git add` 暂存但未提交**（HEAD 仍 `0807a29`）；快照 `snap2/snap2-staged.diff`、`snap2/round129-rsi-round.md`。
- 相对 snap1 的变化：①R129-C1 `alt_cost` 由 `中` 改为 `高` → 记录方复跑 `check:value` **6/6 PASS，M1(P0) 已修**；②新增 `docs/review/round129-rsi-round.md`（双清单/变更单表/红→绿/回归/backlog，全量测试 600s 超时如实标 UNEXEC）+ `ledger-rounds.md` 轮 129 段；③**M2(P1，`_r128_mutation_probe.mjs` M3 夹具失配)、M3（探针复制规则假绿/`allExist`/死码）、M4（`node:fs` 等 scheme）、M5（`--path=./x` 与用例缺口）均未处理**，文件未动。
- 中止原因：`git add`/`sys.exec` 审批确认过期后模型重复重试同一调用 → 平台「检测到循环调用」`RUN_ABORTED`（非上游 429、非代码问题）；记录方已发续跑 4 限定「只 commit + 确认 hash + 收口正文，禁止重试」。
- 结论：snap2 仅关闭 P0；4 条 P1 与 3 条 P2 仍开放，待提交后（snap3/终态）复审。

## 终态核对（snap3 / commit `aee408a`，2026-12-31 16:44 UTC+8）

- 提交：`aee408a`（分支 rsi-a，7 文件 +192/−10），**内容与已审突的 snap2 逐行一致**（记录方 `diff` 快照 vs `git diff 0807a29 aee408a` → 一致）。续跑 4 `RUN_COMPLETED`（1 次工具调用：git commit → 收口正文），收口正文如实声明全量 `npm test` 600s 超时 = UNEXEC、轮次号落 129。
- 记录方复核（只读）：`check:value` 6/6 PASS；定向测试 `mcp-arg-flags` 3/3、`r122-dogfood-root` 2/2、`mcp-path-discipline` 6/6、`mcp-spawn-entry` 8/8 全绿（合计 11/11 + 8/8）。
- 仍开放（提交未处理，与 snap2 同）：**P1 M2** `_r128_mutation_probe.mjs:82` M3 夹具 `find` 串仍为旧 ROOT 行 → M3 破坏夹具 `FIXTURE-ERROR`；**P1 M3** 探针复制 `isResolvableArg`、`allExist` 对 flag 查盘、`cwdIndependent` 死码；**P1 M4** `node:fs`/`mailto:` 等 `scheme:` 未覆盖；**P1 M5** `--path=./x` 豁免与用例缺口；**P2 M7** `--root=` 破坏性语义、三重 URL 正则拷贝；**P2** `probe-root-anchor.test.ts:159` 硬编码本机路径（A 自报 backlog）；`wt-a/codelens-run/` 未跟踪副产物；`round124/126-dogfood.txt` EOL 噪声。
- 终端判定：**P0 关闭；4 条 P1 全开放（未修）；3 条 P2 开放**。M2 第一轮审查闭环结束，下一轮增量以 `aee408a` 为基线。
