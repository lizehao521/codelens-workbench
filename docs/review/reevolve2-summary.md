# 重新进化主题（第二轮）· ① → ③ → ② 串行收官记录（2027-01-01）

> 来源：「进化策略引擎」v1.7.1 L3 全套进化（六维三档竞技场 🥇① > 🥈③ > 🥉②，用户裁定「全要，① → ③ → ② 串行」）。
> 执行：CodeLens 实例 8080（`group/group` → 换池）+ 记录方 M2 守护、核验与接管收口。
> 纪律：串行 WIP=1、单不绿不开下一单、每阶段独立提交、**不 push**（未授权，代理曾 502）。

## 三阶段提交链

| 阶段 | 提交 / 产物 | 核心内容 | 核验读数 |
|---|---|---|---|
| **①** `target_preflight` 机械闸 | `fc86e0e` + `6c2bf22`（R141-C1） | `scripts/check-target-preflight.mjs` + `scripts/lib/target-preflight.mjs` + 判据 10 例 + 样例清单 + `value-check` 条目；把 v1.7.1 文字纪律升为机械闸（越界 / 不存在 / 未到期即 FAIL） | 定向 **10/10**；三类负向 + 正向实查；四闸全过；166 调用 0 上游错误 |
| **③** UNEXEC 阻塞-恢复账 | `aaed9c9`（R142-C1） | `docs/review/blocked-register.md` + `scripts/check-blocked-register.mjs` + `lib` + 判据 11 例；6 条阻塞集中入账（含恢复条件/复检命令/责任方） | 定向 **11/11**；`--check` 6 条一致；四闸全过；会话因商汤 200109 中断后记录方本地收口 |
| **②** 模型基线对照 | 本次提交（R-NEXT2-②） | `scripts/model-baseline.mjs`（串行 ≤2 次小请求、非 2xx 即止、不重试、不伪造读数）+ `docs/review/model-baseline-20270101.md`；`CAPABILITY-LEDGER.md` 模型事实行；`blocked-register.md` 增 BLK-07 | `--dry-run` PASS；三模型实测 404 UNEXEC；四闸全过 |

## ② 的真实读数与模型池现状

- **本次实测**（2027-01-01，串行 3 次请求，非 2xx 即止、无重试）：`group/group`、`auto/deepseek-v4.1-flash-free`、`opencode-zen/deepseek-v4.1-flash-free` 全部 **HTTP 404 UNEXEC**——路由组已撤 / 该 provider 不再服务 / OpenCode Zen 已关闭。换池前另实测到 OpenCode Zen **429 `Free usage limit reached`** 与商汤小浣熊 **200109 暂停 3 小时**。
- **历史对照（已实测，非本次）**：旧池 `hundred-milion-seek/deepseek-v4.1-flash-free` 复核短输出 **34–41 tok/s**（30–44 样本）；完整 agent 会话有效产出 900–1400 tok/min，输入侧约 22 万 tok/min。
- **magpie 404 原文列出的当前可服务模型（24 项，节选）**：`nvidia/moonshotai/kimi-k3.1-pro`、`nvidia/minimaxai/minimax-m3.1-flash`、`nvidia/qwen/qwen4-35b-a3b`、`nvidia/nvidia/nemotron-3-ultra-550b-a55b`、`nvidia/stepfun-ai/step-5-preview` 等。用户给出具体 model id 后用 `node scripts/model-baseline.mjs --models=<id>` 即可复算真实速度基线。
- **M2 接管说明**：② 会话 `Sc904z` 因 429 在 0 工具调用处失败；脚本初版把 404 误判为 OK，M2 修正为「非 2xx 即 UNEXEC、即止不跑第二次请求」，重跑后产出真实读数，未伪造任何 tok/s。

## 未决与交接

- **BLK-07 已闭合**：21:37 用户恢复 `group/group` 后复算真实基线——`group/group` 18.1 tok/s（2047ms / 37 tok）、`nvidia/qwen/qwen4-35b-a3b` 43.6 tok/s（1055ms / 46 tok），两者 tools 形态均 HTTP 200 `stop`；`blocked-register.md` 已补复检读数与日期转 `recovered`，404 UNEXEC 读数留在 CAPABILITY-LEDGER 历史行。
- **push**：本地 `main` 领先 `origin/main` 7 笔（含本次提交则 8 笔），未推送；待用户授权与代理恢复。
- **下一阶段候选（未开工）**：用户指出的「需求侧闭环」——gap 产线/核销线、能力账本刷新、「不需要/停止」判据，与 H1/H2/H3/H5 从 UNEXEC 转可测读数；建议作为独立候选进竞技场，不与 ①②③ 混跑。
