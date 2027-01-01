# 轮 139 · 自己 RSI 进化自己（五轮连跑第 4 轮）· 互审（诊断 → 复核钩子推理抑制 + 超时可配）

- 基线 `5cbd799`（main）。v5.2 完整轮，靶区 S1（复核 unexec 根治）。记录方轮间已重启 8080（R138 新钩子生效 + `RSI_MODEL_ROTATION` 含 `group/group`）。
- 本轮新增硬性要求：轮末 12 片全量必须跑成；动复核语义保持「截断/垃圾 → unexec 不猜测」底线。

## 开工 6 步

1. 读账本 + M2 `round138-m2-review.md`（P2-1 三条路线 / P3-2 换模型 ID 而非参数开关）。
2. 基线：tsc 0 错；全量 **652 / 4855 / 4853 passed / 2 skipped / 0 failed**（537s）；既有红 0。
3. 定轮次：五轮连跑 136–140，本轮 139。
4. 判模式：互审（存量复核钩子）。
5. 每单四步：C1 一张（推理抑制 + 超时可配，同一根因「推理型上游」的两面）。
6. 收尾：账本 / 主日志 / 本文件 / 轮末全量。

## ① 诊断

### 8080 新钩子实况（R138 生效后）

| 时间 | status | completion | latency | reason |
|---|---|---|---|---|
| 01:04–01:05 ×29（重启前，旧代码） | unexec | 400 | 5-7s | 不是可解析的 JSON |
| **01:08 ×4（重启后，新代码）** | **unexec** | **0** | **15.0s** | **复核调用失败：…15s 内没有响应（超时）** |
| 01:08:01 | confirmed | 109 | 3.8s | — |

**截断变成了超时**：2000 预算下上游思考 23-27s，`runtime.ts:245` 硬编码 15s。文案指向 `UPSTREAM_TIMEOUT_MS`（主循环变量），对复核无效。

### 真实 magpie 对照实验（同一组 facts，`.tmp-r136/out/r139-diag-{a,b,c,d}.log`）

| 配置 | 成功 | completion | 延迟 |
|---|---|---|---|
| 无干预 @400（R138 前） | 0/4 | 400 截断 | 5-6s |
| 无干预 @2000（R138 现状） | 0/4 | 2000 截断 | 23-27s |
| 无干预 @4000 `group/group` | 4/6 | 1353-4000 | 16-46s |
| 无干预 @4000 `zcode/GLM-5.4-Trial` | 4/6 | 1381-4000 | 17-38s |
| `/nothink` 单独 @400 | 0/2 | 400 截断 | — |
| system 禁推理单独 @400 | 0/2 | 400 截断 | — |
| **组合 @400** | **3/6** | 156-400 | 3-6s |
| **组合 @2000（最终）** | **6/6** | 245-1198 | 4-15.5s |

### 路线裁决

- **(b) 换非推理裁判：不可行**——magpie 两个模型均推理（4000 下各 2/3 截断）。M2 P3-2「换模型 ID 而非参数开关」已实测，无可用 ID。
- **(a) 能力探测定预算：不可行**——思考长度是 prompt 相关（同模型 1353-3439），不是模型属性。
- **(c) 自适应重试：不做**——4000 仍截断，重试只翻倍延迟。
- **破局：prompt 侧组合干预**（system 禁推理 + `/nothink`），单独任一无效、组合显著；预算保持 2000；超时可配。

### 空转 / 裸奔

- **A1**｜`review.service.ts` SYSTEM_PROMPT / user 消息｜推理型上游把复核当推理题，61–100% unexec｜修复：组合干预。
- **A2**｜`runtime.ts:245`｜超时硬编码 15s + adapter 文案指错变量｜修复：`REVIEW_TIMEOUT_MS` 可配 + reason 指向正确变量。
- **B1**｜无判据锁 prompt 推理抑制形态、无判据测超时归因｜补闸：新判据 5 例。

### 闸三问

- A1 → 判据=`review-reasoning-suppression.test.ts` 5 例红→绿；闸门=tsc + 四闸 + 轮末全量；账本=主日志 + ledger-rounds + value-check + CAPABILITY §2。
- A2 → 判据=同上（超时 reason 两例）；闸门=同上；账本=同上。
- B1 → 判据=同 A1；闸门=不适用 · 理由：随全量跑；账本=同 A1。

## ② 变更单

| 编号 | 类型 | 来源 | 位置 | 自用回路 | 闸三问 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|---|
| R139-C1 | 修复 | A1+A2+B1 | `review.service.ts` + `runtime.ts:245` | 工具调用后独立复核；痕迹 `r138-dogfood-r139after.json` | 判据=5 例红→绿；闸门=tsc+四闸+轮末全量；账本=五件 | HEAD 3 红 → 5/5；真实三代对照 unexec 100% → 17% | commit:5cbd799 | 验收绿 |

## ③ 执行 R139-C1

- ① 判据/红：新增 `server/tests/review-reasoning-suppression.test.ts` 5 例（attribution=human）。红（实现=HEAD）**3 红 / 2 绿**：system 无禁推理、版本仍 r6、超时 reason 不含 `REVIEW_TIMEOUT_MS`；2 绿 = 不变式（只喂事实、非超时 reason）。`.tmp-r136/out/r139-c1-red.json`。
- ② 实现到绿（node 精确替换 6 处，各命中 1 次）：`REVIEW_PROMPT_VERSION` r6→r7；SYSTEM_PROMPT +2 注释 +1 行；user 末尾 `\n/nothink`；catch 分支识别 `AppError.code === UPSTREAM_TIMEOUT` → reason「复核超时（REVIEW_TIMEOUT_MS，推理型上游可能需要 30s+）：…」；import AppError/ErrorCode；`runtime.ts` 读 `REVIEW_TIMEOUT_MS`（clamp 1s–120s，默认 15s）。review.service.ts 222→231（上限 300），runtime.ts 498→500（上限 534）。绿 **5/5**；`review-truncation` **6/6 零改动**；`review.service` 5/6 → 更新 `:130` 版本断言 r6→r7 → **6/6**。
  - **改既有断言说明**（tests/ 属人目录）：`review.service.test.ts:130` 「prompt 版本号稳定（判据可追溯）」锁的是「版本号是已知常量可追溯」，不是「永不变」。prompt 内容变了版本必须跟，否则 r7 输出会被归到 r6 名下。用例名、断言强度不变，期望值 r6→r7，变更单已声明。
  - `env.ts` 469/469 无余量，`REVIEW_TIMEOUT_MS` 未入 schema，`runtime.ts` 直读（有 `:238 KRSI_BIN_PATH` 先例），记 backlog S3。
- ③ 自用验用：见下节。
- ④ 对账：验收绿；模型=执行 GLM-5.4 / 验证=同模型切视角（机器读数：红绿 JSON + dogfood JSON + diag a-d）。

### 自用回路与自用痕迹

- 环节：每次 agent run 工具调用后的独立复核。
- 触发：`tsx .tmp-r136/r138-dogfood.mts r139after 6`——真实 `ReviewService` 类 + 真实 adapter + 真实 magpie，in-memory DB，`timeoutMs: 40_000`（隔离验用，不受生产 15s 干扰）。
- 产出（同一组 facts 三代对照）：

| 版本 | 结果 | unexec 率 |
|---|---|---|
| R138 before（400，无干预） | unexec ×4 | 100% |
| R138 after（2000，无干预） | unexec ×4 截断 | 100% |
| **R139 after（2000 + 组合干预）** | **confirmed ×5 / unexec ×1** | **17%** |

  confirmed：completion 185 / 200 / 325 / 516 / 1743，延迟 3.7 / 4.1 / 6.5 / 9.6 / 23.7s；unexec 1 条：2000 截断（reason 诚实）。
- **诚实读数**：干预是软的，第 4 条 1743 token/23.7s、第 5 条仍截断；两条超 15s——生产默认 15s 下会记「复核超时（REVIEW_TIMEOUT_MS…）」，要吃到 5/6 需 `REVIEW_TIMEOUT_MS≈30000`。
- 痕迹位置：`.tmp-r136/out/r138-dogfood-r139after.json`；`.tmp-r136/out/r139-diag-{a,b,c,d}.log`。

## ④ 验收

- 定向：`review-reasoning-suppression` **5/5**｜`review.service` **6/6**｜`review-truncation` **6/6**。
- tsc：server 0 错。
- 四闸（提交 `2a1ec3f` 后当场复跑真读数）：`check-value` 6/6（**35 条**）｜`check-file-size` 1586 文件 / 1586 未超上限 / 0 越线｜`check-code-shape` 686 文件 / 违规 0｜`check-change-forms --base=5cbd799` **8/8**（F3 base=5cbd799 新增行 1 张变更单三问齐备、F4 判据先行 2 src ↔ 2 测试 2/2、F7 符号命中 2/2）。
- 轮末全量：见「轮末全量」节（653 / 4860 / 4858 passed / 2 skipped / 0 failed）。

## 轮末全量

**653 文件 / 4860 用例 / 4858 passed / 2 skipped / 0 failed**（533.4s，12 片并发，`r139final2`，rc=0；`.tmp-r136/out/r139final2.{rc,summary.json,log}`）。较开工基线 `r139-base`（652 / 4855 / 4853 passed / 2 skipped / 0 failed，537s）正好 **+1 文件 / +5 用例** = 唯一新增 `server/tests/review-reasoning-suppression.test.ts` 5 例，数字自洽。本轮新红 0；既有红 0。**H4 达标**。

| 标记 | 文件 | 用例 | passed | skipped | failed | 耗时 | rc |
|---|---|---|---|---|---|---|---|
| `r139-base`（开工基线） | 652 | 4855 | 4853 | 2 | 0 | 537015ms | 0 |
| `r139final`（首跑） | 653 | 4860 | 4857 | 2 | 1 | 535497ms | 0 |
| `r139final2`（复跑终版） | 653 | 4860 | **4858** | 2 | **0** | 533405ms | 0 |

- **诚实记录首跑那 1 红**：`server/tests/bridge-selftest.test.ts`「桥接派单 等价 run_report 能被归因解析，且不被误判成环境故障」`TestTimeoutError: Test timed out in 60000ms`。诊断：该用例每次 `npx tsx` 起子进程，3 路并发下机器负载抖动（`r139final` shard 4 耗时 177105ms vs 基线 155982ms）；隔离单跑 4/4 通过、shard 4 单独重跑 454/454 通过、全量复跑 `r139final2` 0 failed。属负载抖动 flaky，**未改判据、未改 tests/**，如实记录。
- 痕迹：`.tmp-r136/out/r139-{base,final,final2}.{rc,summary.json,log}`、`r139final2-s1..s12.json`、`r139final2.files.json`。
- 收口说明：u 段会话 `812d06fe`（日志 `codelens-run/dual-r139-u.log`）跑 114 次工具调用把所有实测做完，仅因连续读尚未生成的 `.tmp-r136/out/r139final2.rc` 触发 `fs.read` 熔断（`finishReason=circuit_open`）中止；产物均已落盘，本次纯文档回填补收口（零 src 改动）。

## 剩余 backlog

- **S1** 复核 unexec 残余 ~17%（软干预偶发多想）。
- **S2**（记录方）8080 env 加 `REVIEW_TIMEOUT_MS`（建议 30000）。
- **S3** `REVIEW_TIMEOUT_MS` 迁入 `env.ts` schema（env.ts 469/469 需先压行）。
- **S4** `resolve-model.ts` `.env` 死分支｜**S5** gap→题机械通道｜**S6** `:213` 用例名｜**S7** gaps 缺 status｜**S8** `/decisions` halt｜**S9** scheduler 硬编码默认。
