# 轮 138 · 自己 RSI 进化自己（五轮连跑第 3 轮）· 互审（诊断 → 复核钩子截断修复 + 注释精炼）

- 基线 `8652b9f`（main）。v5.2 完整轮，靶区 S9（记录方 M2 轮 137 P3-1）：运行时独立复核钩子 unexec 率 85–92%，对抗验证近似未启用。
- 本轮新增两条硬性要求：① 轮末 12 片全量必须跑成（M2 P2-1，连续两轮 UNEXEC）；② 改复核钩子保持「只读复核」定位——只修截断/解析，不弱化口径、不把 unexec 改判通过。

## 开工 6 步

1. 读账本：`CAPABILITY-LEDGER.md` + `ledger-rounds.md` 轮 137 + M2 `round137-m2-review.md`（P3-1 S9 实锤 / P3-3 注释失真 / P2-1 轮末全量）。
2. 基线：tsc server 0 错；全量 12 片 × 3 **651 文件 / 4849 用例 / 4847 passed / 2 skipped / 0 failed**（567s）。三轮以来首个零红基线。既有红 0。
3. 定轮次：五轮连跑 136–140，本轮 138。
4. 判模式：互审（靶区是存量 RSI 复核钩子）。
5. 每单四步：C1 修复（截断可见 + 预算）、C2 精炼（注释订正），各自独立提交。
6. 收尾：账本 / 主日志 / 本文件 / **轮末全量**。

## ① 诊断

### 实查读数（`server/data/codelens.db` `agent_reviews` 全历史）

| status | n | completion_tokens min/avg/max | avg latency |
|---|---|---|---|
| confirmed | 345 | 9 / 79 / 400 | 6.4s |
| underestimated | 76 | 56 / 138 / 358 | 8.0s |
| **unexec** | **654（61%）** | **0 / 353 / 400** | 8.6s |

unexec 最近 12 条：`completion_tokens=400` ×12、reason 恒「复核输出不是可解析的 JSON，按未执行处理」、prompt ≈ 1886–1903。

### 真实上游对照实验（`.tmp-r136/out/r138-diag.log`，同 prompt 同 facts）

| 配置 | finish_reason | completion | content | reasoning_content |
|---|---|---|---|---|
| `maxTokens=400`（现状） | **length** | 400 | **空** | 118 chars |
| `maxTokens=2000` | **stop** | 1631 | `{"status":"confirmed","findings":[]}` | 594 chars |
| `400 + thinking:disabled` | length | 400 | 空 | 114 chars |
| `2000 + thinking:disabled` | length | **2000** | 空 | 751 chars |

结论：400 全被思维链吃掉、JSON 一个字没开始；**只有加 maxTokens 有效**（`thinking:disabled` 对 magpie 无效）。

### 根因链（源码）

1. `review.service.ts:134` `maxTokens: 400` 硬编码（头注释 `:11` 明写）。
2. `:147` 只取 `result.content`，**丢弃 `result.finishReason`**——`openai-compatible.adapter.ts:580,589` 明明返回了它。
3. `:171-180` `parseResult(content)` 对截断输出（无闭合 `}`）返 `null` → `:179` 与「模型输出垃圾」记成同一种 unexec。
4. adapter 自己在探测路径（`:102-110 ProbeOutcome.probe_truncated`）早已识别「推理型模型思维链吃掉预算」并单列——复核钩子没跟上。

### 空转清单（方向一）

- **A1**｜`review.service.ts:134,147,179`｜复核钩子在推理型上游下 61–92% unexec 且无法归因｜风险：对抗验证（M2 只读复核）近似未启用，却显示「有复核」｜修复方向：加预算 + 读 finishReason + 分开归因。
- **A2**｜`dispatch-fidelity.mjs:8`｜头注释前提在 R137 后失真（记录方 P3-3）｜风险：读者以为主模型一定被探针实证｜修复方向：注释订正。

### 裸奔清单（方向二）

- **B1**｜`review.service.test.ts` 6 例 `fakeAdapter` 固定 `finishReason:'stop'`，无一例测 `length`、无一例锁 maxTokens｜补闸：新判据 6 例（不改既有断言）。

### 闸三问

- A1 → 判据=`review-truncation.test.ts` 6 例红→绿；闸门=tsc + 四闸 + 轮末全量；账本=主日志规范行 + ledger-rounds + value-check + CAPABILITY §2。
- A2 → 判据=等价证据（既有 35/35 + 7/7）；闸门=不适用 · 理由：纯注释；账本=主日志 + ledger-rounds + value-check。
- B1 → 判据=同 A1；闸门=不适用 · 理由：随全量跑；账本=同 A1。

## ② 变更单

| 编号 | 类型 | 来源 | 位置 | 自用回路 | 闸三问 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|---|
| R138-C1 | 修复 | A1 + B1 | `review.service.ts` | 每次工具调用后的独立复核；痕迹 `r138-dogfood-{before,after}.json` | 判据=6 例红→绿；闸门=tsc+四闸+轮末全量；账本=主日志+ledger-rounds+value-check+CAPABILITY | HEAD 3 红 → 6/6；真实上游 before/after 对照 | commit:8652b9f | 验收绿 |
| R138-C2 | 精炼 | A2（P3-3） | `dispatch-fidelity.mjs:7-11` | —（纯注释） | 判据=等价 35/35+7/7；闸门=不适用·纯注释；账本=同上 | 既有判据零改动复跑绿 | commit:8652b9f | 验收绿 |

## ③ 执行

### R138-C1 · 修复
- ① 判据/红：新增 `server/tests/review-truncation.test.ts` 6 例（**attribution=human**）。红读数（实现=HEAD）：**3 passed / 3 failed**——3 绿 = 不得改变的既有行为；3 红：`expected '复核输出不是可解析的 JSON…' to contain 'length'`、`expected 400 to be greater than or equal to 1600`、落库 reason 不含 length。证据 `.tmp-r136/out/r138-c1-red.json`。
- ② 实现到绿（node 精确替换 5 处，每处断言恰好 1 次）：头注释 1→5 行、`maxTokens: 2000`、`let finishReason = ''`、捕获 `result.finishReason`、结算段 `truncated = !parsed && finishReason === 'length'` → reason 三分支。**209→222 行**（上限 300）。绿 **6/6**；既有 `review.service.test.ts` **6/6 零改动**（证明「非 JSON → unexec，不猜测」语义、temperature 0、prompt 版本均未动）。tsc 0 错。
- ③ 自用验用：见下节。
- ④ 对账：验收绿；模型=执行 GLM-5.4 / 验证=同模型切视角（机器读数：红绿 JSON + dogfood JSON + diag.log）。

### R138-C2 · 精炼
- node 精确替换 1 处（断言 1 次）：`:8-9` 两行 → 四行，如实说明「保留 primary 只是不替配置方改 MODEL；主模型仍可能不在列表」。68→70 行。
- 等价证据：`dispatch-channel-fidelity` **35/35** + `probe-model-selection` **7/7**（`.tmp-r136/out/r138-c2-*.json`）。

### 自用回路与自用痕迹（R138-C1）

- 环节：每次 agent run 工具调用后的独立复核（对抗验证 / M2 只读复核的运行时来源）。
- 触发：`tsx .tmp-r136/r138-dogfood.mts before|after 4`——直接实例化**真实 `ReviewService` 类 + 真实 `OpenAICompatibleAdapter` + 真实 magpie `group/group`**，in-memory DB 隔离；before 模式由外层脚本把 `review.service.ts` 换成 HEAD 版、finally 恢复。
- 调用链：`ReviewService.review` → `adapter.chat` → magpie → `parseResult` → `persist(agent_reviews)`。

| | before（HEAD，maxTokens 400） | after（工作树，maxTokens 2000） |
|---|---|---|
| status ×4 | unexec ×4 | unexec ×4 |
| completion ×4 | **400** ×4 | **2000** ×4 |
| reason ×4 | 「复核输出不是可解析的 JSON，按未执行处理」 | 「复核输出被截断（finishReason=length，completionTokens=2000），按未执行处理」 |

- **诚实读数**：这组 facts（指向真实 `review.service.ts` 路径 + 40 行 diff）下 unexec 率**未降**——推理型模型对此类复核稳定思考 >2000 token。但账本从「不知道为什么」变成「知道是预算不够、差多少」。另一组 facts（诊断实验）2000 已足够（1631 → stop → 正确 JSON）。**本单修的是归因可观测性 + 预算从「必然截断」提到「部分场景够」，不是「unexec 率归零」**——没有为了刷绿在验用后调大数字。
- 痕迹位置：`.tmp-r136/out/r138-dogfood-{before,after}.json`（status 分布 + 每次 reason/completion/latency）；`.tmp-r136/out/r138-diag.log`（4 配置对照）。

## ④ 验收

- 定向：`review-truncation` **6/6**｜`review.service` **6/6**（零改动）｜`dispatch-channel-fidelity` **35/35**｜`probe-model-selection` **7/7**。
- tsc：server 0 错（client 无改动 UNEXEC）。
- 四闸：`check-value` 6/6 PASS（**34 条**）｜`check-file-size` 1585 文件 / 0 越线｜`check-code-shape` 686 文件 / 违规 0｜`check-change-forms --base=8652b9f` 8/8（提交后读数见主日志）。
- 规范行机械验证：`extractTickets` 对 R138-C1 / R138-C2 各命中 1 行、`hasThreeQuestions: true`、类型解析「修复 / 精炼」。
- **轮末全量 12 片（硬项）**：见下方「轮末全量」节。
- H1–H5：H1 UNEXEC｜H2 未达｜H3 未达｜H4 见轮末全量｜H5 UNEXEC。

## 轮末全量

**652 文件 / 4855 用例 / 4853 passed / 2 skipped / 0 failed**（545.7s，12 片 × 3 并发；含 R138-C1 + R138-C2 终版；`.tmp-r136/out/r138-final.summary.json`）。本轮新红 0；既有红 0。较开工基线 651/4849：+1 文件（`review-truncation.test.ts`）、+6 用例（其 6 例），数字自洽。**M2 P2-1 闭合**：三轮来首次轮末全量跑成（轮 136/137 均 UNEXEC）。H4 本轮达标（全量零红，基线豁免外无红）。

## 剩余 backlog

- **S1** 复核钩子 unexec 率根治：推理型裁判稳定思考 >2000 token。候选 (a) 按 `/v1/models` 能力探测决定 maxTokens；(b) 换非推理模型做裁判（§15 裁判≠运动员）；(c) 截断时自适应加预算重试一次（仍判 unexec 若再截）。下轮候选。
- **S2**（记录方）8080 实例 env `RSI_MODEL_ROTATION` 加 `group/group`。
- **S3** `resolve-model.ts` `.env` 死分支。
- **S4** gap / agent_actionable → tasks.json 机械通道。
- **S5** `dispatch-channel-fidelity.test.ts:213` 用例名前提错误（只记录）。
- **S6** `gaps.jsonl` 1 行缺 status。
- **S7** `/decisions` 2026-11-25 halt 销账未核。
- **S8** `scheduler.service.ts:56` 硬编码默认指向不存在模型。
