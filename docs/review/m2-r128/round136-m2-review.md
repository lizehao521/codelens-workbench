# 轮 136（R136-C1）M2 只读对抗复核 · 记录方

> 范围：`1c7ba46`（基线）→ `58143d1`（R136-C1，唯一一笔）。
> 会话 `dfa6fb2a-2206-48b1-ae7a-19e17927b54d`（`group/group`）；有效续跑 01:37→01:52（14m57s，92 次调用，finishReason=stop）。
> 方式：只读复核 + 复跑取证；不改判据、不动断言语义、不抬 ceiling。

## 结论

**通过。P0=0 / P1=0 / P2=2（只记录）/ P3=4（只记录）。**

## 核对项

| 项 | 复核动作 | 结果 |
|---|---|---|
| 提交边界 | `git show --stat 58143d1` | 1 笔提交、8 文件：controller（src 1）、新增判据 1、轮 136 文档 4（`RSI-REVIEW-LOG-NEW.md` / `ledger-rounds.md` / `round136-rsi-round.md` / `CAPABILITY-LEDGER.md`）、`value-check.json`、`.self-upgrade/ledger.jsonl`（+1 后台行）。无既有测试/脚本/schema 改动，未 amend |
| 判据是否放宽 | `git show --name-only 58143d1` | `scripts/`、`server/scripts/`、既有 `server/tests/**` **零改动**；只新增 1 个测试文件，无 `.skip/.only/.todo` |
| C1 代码 diff | 读 `server/src/controllers/rsi-reflection.controller.ts` 全文 | 新增 `readJsonl`（坏行跳过、寻不到文件回 []、外层 try 兜 500）+ `RsiReflectionSources` 可注入路径（缺省 `GAPS`/`LEDGER` 不变）；`getReflection` 合并 gaps（`status` 默认 open、`?status=` 枚举过滤、`severity→priority`、`gaps[]` 五字段、`evidence[]`）与 ledger 旧读法，按 `at` 字符串倒序后 `slice(0, limit)`；响应外壳 `{reflections,total}` 与 `limit` 默认 1 未变；`getFailedRuns` 零改动；`db` 仍为参数属性（`this.db` 被 used） |
| 靶区判据复跑 | `npx vitest run tests/rsi-reflection-controller.test.ts` | **7/7 passed**（968ms），与提交信息一致 |
| 红→绿取证 | 读 `.tmp-r136/out/c1-red.json` / `c1-green.json` | 同一 7 例判据：旧实现 1 passed / 6 failed（全 `expected +0`）→ 新实现 7/7；红跑由脚本 `finally` 还原实现，工作树未留旧版 |
| 自用回路实况 | 停旧实例 → 受管后台重启 8080（新 pid 149824）→ `curl /api/v1/rsi/reflection?limit=100` | **total 12**，首条 `priority=high / area=iteration`；与 `gaps.jsonl` 分布（open 12 / verified 1 / resolved 1 / 缺 status 1，共 15 行）吻合；改前同端点为 `{"reflections":[],"total":0}` |
| 四闸（记录方复跑） | `check-value` / `check-file-size` / `check-code-shape` / `check-change-forms --base=1c7ba46` | value **31 条 PASS**（V1/V2/V3/V4/V7 过、V6 仅历史存量 WARN、V9 SKIP）；file-size PASS；code-shape 686 文件违规 0；change-forms **8/8**（F4 1 src↔1 测试、F7 1/1；F3/F6 SKIP 见 P2-2） |
| 开工基线自洽 | `base.summary.json` 12 片 | 649 文件 / 4838 用例 / 4835 passed / 2 skipped / 1 failed；唯一红为 `rsi-reflection-controller.test.ts` 开发中间版（`limit` 未传时的旧稿），HEAD 不含该文件 → **既有红 0**。与报告一致 |
| 工作树残留 | `git status --short` | 仅 `.tmp-r134/`、`.tmp-r136/`（约定不入库）；验用实例的 `codelens-dogfood-18080.db*` 已删 |
| 自查打回记录 | 读 round136 报告与日志 | 2 次自打回均如实记录：首版构造丢 `this.db`（编译前修正）、同文件两次 `replace` 并行互相覆盖导致测试头丢失（改串行修回）。落盘为 backlog S7 |

## P2（2 条，只记录，无实际影响）

1. **`total` 是截断后的长度**：`total: reflections.length`（`slice(0, limit)` 之后）。原契约即如此，但接入 12 条 open gap 后，默认 `limit=1` 使默认响应恒为 `total:1`，与「12 条待派单」直觉冲突。当前 client 侧零消费方，无实际影响；若后续接 UI，宜另加 `openTotal` 或把 `total` 改成截断前总数（属契约变更，需单独立单）。
2. **change-forms F3 三问机械闸对本轮单未生效（SKIP，0 张单）**：主日志轮 136 段的写法是 `- **② 变更单**：C1 修复｜…`，不符合 `value-facts.mjs` 提取变更单行的规则（行首 `- ` / `* ` 后需紧跟 `**R\d+-C?\d+｜`）。本单三问实际齐备（`value-check` V2 已独立校验通过），但 F3 未覆盖即闸门让位。未在本轮改文档/改闸（避免记录方为凑正则动已入库流水）；记入 backlog，下一轮按规范行格式登记即可恢复覆盖。

## P3（4 条，只记录，不改）

1. `gaps.jsonl` 15 行中 1 行缺 `status` 字段 → 任何 `?status=` 都取不到该条（默认 open 也不含它）。属数据卫生，不是端点缺陷；那 1 条需人工补 status。
2. `getFailedRuns` 复用 `ReflectionQuerySchema`：新增 `status` 枚举后，`/failed-runs?status=bogus` 现在返回 400（原来被忽略）。无消费方，行为更严，可接受。
3. `.self-upgrade/ledger.jsonl` 又带 1 行运行时后台产出（`UPSTREAM_UNREACHABLE`，17:41:19）随 C1 入库——与轮 134 P3-1 同族旧习，且正是本单 backlog S1（`modelRotation` 漂移）的又一实证。
4. 复核通道：本轮 `review_result` 共 73 次，其中 **67 次 `unexec`**（`completionTokens` 恒 400、reason「复核输出不是可解析的 JSON」）——运行时内置 M2 复核钩子在当前模型下等同未启用。非本轮改动引入，记录备查。

## 未跑

- 轮末含本单改动的 12 片全量未跑（会话如实记 UNEXEC，backlog S4）；记录方以靶区定向 7/7 + 四闸 + 实况 HTTP 复验替代。
- server+client tsc 采信会话读数（`tsc rc=0`，本轮仅改 server controller，client 零改动），记录方未重跑。
