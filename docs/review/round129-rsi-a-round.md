# 轮 129 · 自主 RSI 单轮闭环（修复 ×2）· rsi-a 分支线

> 主日志 `RSI-REVIEW-LOG-NEW.md` 846KB > 500KB，本轮节记录落于此文件，供主日志合并 / 引用。
> 编号说明：上一轮为轮 128（提交 `0807a29` R128-A-C1），本轮为轮 129；文件名按序沿用 `round<轮次>-rsi-round.md`。
> 合并说明（并 main 时）：主线另有一条同号记录 `docs/review/round129-rsi-round.md`（收口轮 128 遗留 / R129-C1 批量同构 N=15）。本文件为 rsi-a 分支线的轮 129 记录，并入后改名 `round129-rsi-a-round.md` 以示区分。

## ① 诊断双清单

**方向一（以逻辑审质量：空转 / 假绿）**

| 编号 | 位置 | 现象 | 风险 |
|---|---|---|---|
| D1-1 | `server/src/services/mcp/mcp-path-discipline.ts:46` | `args` 一律 `path.resolve(cwd, arg)`，`--stdio` / `-y` 这类 CLI flag 被改写成 `<cwd>/--stdio` | spawn 时子进程收到错误参数，MCP 起不来；判据缺失（`mcp-path-discipline.test.ts` 只测相对路径与绝对路径） |
| D1-2 | `docs/review/_r122_dogfood.mjs:28` | 自用探针校验的接线字符串仍是旧写法 `resolveServerEntryPaths(config, process.cwd())`，而管理器早已改为 `resolveSpawnEntry(config, scrubEnv)` | 探针恒 `FAIL 自用验用` + exit 1，自用验用回路失效（假红） |
| D1-3 | `docs/review/_r122_dogfood.mjs:14` | `ROOT` 语义是 `server/` 目录，与同批 6 个脚本（`ROOT` = 仓库根）不一致 | `--root=<仓库根>` 时去 `<仓库根>/config/mcp-servers.json` 找文件 → ENOENT |

**方向二（以质量审逻辑：裸奔）**

| 编号 | 位置 | 现象 | 风险 |
|---|---|---|---|
| D2-1 | `server/tests/probe-root-anchor.test.ts:159` | 断言里硬编码本机绝对路径 `C:/Users/Admin/Desktop/codelens-wt-a/...` | 换目录 / 换机器必红（**未顺手改**，另立 backlog） |
| D2-2 | 全量 `npm test` | `agent.verify(server/test)` 在 600s 内未返回（超时） | 本轮全量回归未取到读数，按规矩记 UNEXEC（非 PASS） |

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据 | 闸三问 | 价值三问 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|---|---|
| **R129-C1** | 修复 | 空转#D1-1 | `server/src/services/mcp/mcp-path-discipline.ts` | `--stdio` 被拼成 `<cwd>/--stdio` → flag / 带协议 URL 原样保留，其余相对路径仍按 cwd 解析 | 新增 `server/tests/mcp-arg-flags.test.ts` 3 例（flag / 短 flag 与 `=形式` / URL），红 3 → 绿 3；既有 `mcp-path-discipline.test.ts` 6 例 + `mcp-spawn-entry.test.ts` 8 例仍绿 | 判据=3 例单测；闸门=`check-file-size` 行数棘轮 + typecheck；账本=本轮记录 + `ledger-rounds.md` | 谁用=本人 / 30 天=无观测 / 替代成本=高（不写 flag 做不到）→ 私人自用 | `commit:0807a29` | **验收绿** |
| **R129-C2** | 修复 | 空转#D1-2/D1-3 | `docs/review/_r122_dogfood.mjs` | 恒 FAIL + `--root=` 语义与同批 6 脚本冲突 → 接线字符串口径同步为 `resolveSpawnEntry(config, scrubEnv)`，`ROOT` 统一为仓库根（`--root=` 覆盖 || 锚定 `import.meta.url`） | 新增 `server/tests/r122-dogfood-root.test.ts` 2 例（cwd=server exit 0 + `--root=<仓库根>` exit 0），红 2 → 绿 2 | 判据=2 例单测；闸门=同批 `probe-root-anchor.test.ts`⑥ 根解析契约不变；账本=本轮记录 + `ledger-rounds.md` | 谁用=本人 / 30 天=无观测 / 替代成本=低 → 私人自用 | `commit:0807a29` | **验收绿** |

## ③ 逐单红→绿读数

**R129-C1**：`test.run tests/mcp-arg-flags.test.ts` → **红 3/3 failed（failure 收集为空，用例收集通过）**；改 `mcp-path-discipline.ts` 增 `isResolvableArg`（空串 / `-` 开头 / `^scheme://` 一律不解析）→ **绿 3/3 passed**；回归 `mcp-path-discipline.test.ts` 6/6、`mcp-spawn-entry.test.ts` 8/8 全绿。

**R129-C2**：`test.run tests/r122-dogfood-root.test.ts` → **红 2/2 failed**（探针恒 FAIL + `--root=` ENOENT）；改 `_r122_dogfood.mjs` 接线字符串与 `ROOT` 语义 → **绿 2/2 passed**。

## ④ 判据塔验收

| 层 | 三态 | 说明 |
|---|---|---|
| L0 机械判据 | **pass** | 新增 5 例全绿；typecheck exit 0；行数棘轮 exit 0（1688/1688）；`check:change-forms` 8/8；`check:value` 见 ⑤ |
| L1 结构化/过程层 | **pass** | 判据先行 → 实现到绿 → 自用验用 → 对账四步齐 |
| L2 语义层 | **unexec** | 无 L2 评估器接线（UNEXEC ≠ PASS） |
| L3 对抗层 | **unexec** | 未做独立红队复验 |

## ⑤ 回归结果

| 门 | 命令 | 读数 |
|---|---|---|
| typecheck | `type.check`（root=server） | **0 错误** |
| 本轮靶区 | `tests/mcp-arg-flags.test.ts` / `tests/r122-dogfood-root.test.ts` | **3/3、2/2 全绿** |
| 调用方回归 | `tests/mcp-path-discipline.test.ts` / `tests/mcp-spawn-entry.test.ts` | **6/6、8/8 全绿** |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **exit 0**（1688 文件 / 0 越线） |
| 变更单闸 | `node scripts/check-change-forms.mjs` | **PASS 8/8** |
| 价值闸 | `node scripts/check-value.mjs` | V2/V3/V4 通过；V1 曾报 `R129-C1 alt_cost=中` 越枚举 → 改 `高` 后复跑 |
| 全量（server） | `agent.verify(package=server, checks=[test])` | **超时 600s 未返回 → UNEXEC**，未取到通过读数，不冒充通过 |

## ⑥ 交付物路径

| 类型 | 路径 |
|---|---|
| 修复（src） | `server/src/services/mcp/mcp-path-discipline.ts` |
| 新增判据 | `server/tests/mcp-arg-flags.test.ts`（3）、`server/tests/r122-dogfood-root.test.ts`（2） |
| 探针修复 | `docs/review/_r122_dogfood.mjs` |
| 价值条 | `docs/review/value-check.json`（R129-C1 / R129-C2） |
| 轮次记录 | `docs/review/round129-rsi-a-round.md` |
| 账本流水 | `docs/review/ledger-rounds.md`（轮 129 段） |

## ⑦ 剩余 backlog

| 条目 | 状态 |
|---|---|
| `probe-root-anchor.test.ts:159` 硬编码本机绝对路径 | 新立（未改） |
| 全量 `npm test` 在 600s 内跑不完 | 需拆分 `test:unit` / `test:integration` 或加长通道 |
| `R126-C3` / `R126-C2` / `R125-C3` / `R120-C3` / `R84-C1` | 沿用上轮登记，未动 |
| `.self-upgrade/baseline.json` 既有 drift | 非本轮引入，未重锚 |
