# 轮 138（R138-C1/C2）M2 只读对抗复核 · 记录方

> 范围：`8652b9f`（基线）→ `114a841`（三笔：`2e13984` C1 / `207e459` C2 / `114a841` 收口回填）。
> 会话 `dfa6fb2a-2206-48b1-ae7a-19e17927b54d`（`group/group`）；有效运行 27m13s、约 100 次调用、finishReason=stop。
> 方式：只读复核 + 独立复跑取证；不改判据、不动断言语义、不抬 ceiling。

## 结论

**通过。P0=0 / P1=0 / P2=2（只记录）/ P3=2（只记录）。**

## 核对项

| 项 | 复核动作 | 结果 |
|---|---|---|
| 提交边界 | `git show --stat` 三笔 | C1：9 文件 +308/−3（review.service.ts +19、新判据 126 行、文档五件、ledger/rejections 后台行各 1）；C2：**1 文件 +4/−2 纯注释**；收口：3 文件纯文档回填。每单独立 commit，未 amend |
| 判据是否放宽 | 读 `review-truncation.test.ts` 全文 + 既有 `review.service.test.ts` diff | `parseResult` / temperature 0 / prompt 版本 / 「非 JSON → unexec」语义**零改动**；`finishReason=length` **仍判 unexec**（只改 reason 归因，未改判通过）——记录方硬要求「不得弱化复核口径」得到遵守 |
| C1 代码 diff | 读 review.service.ts ±19 | maxTokens 400→2000；捕获 adapter 已返回的 `finishReason`；截断 reason 带「finishReason=length，completionTokens=N」与「非 JSON」分开归因；209→222 行（上限 300） |
| 靶区判据复跑（M2 独立） | vitest run review-truncation + review.service | **12/12 passed**（新 6 + 既有 6） |
| C2 等价复跑（M2 独立） | vitest run dispatch-channel-fidelity + probe-model-selection | **42/42 passed**（35+7），零行为变化证实 |
| 四闸复跑（M2 独立） | 四脚本 `--base=8652b9f` | change-forms **8/8**（F3 两张单三问齐备、**F4 判据先行 1/1**——本单改 server/src，红→绿首次被机械背书；F7 1/1）；value 6/6（34 条）；file-size 0 越线；code-shape 0 |
| 自用痕迹真实性 | 读 `.tmp-r136/out/r138-dogfood-{before,after}.json` + `r138-diag.log` | before：4/4 unexec、completion 恒 400、reason「不是可解析的 JSON」；after：4/4 unexec、completion 恒 2000、reason「被截断（finishReason=length，completionTokens=2000）」——与提交主张逐字一致 |
| 轮末全量（M2 P2-1 硬项） | 读 `.tmp-r136/out/r138-final.summary.txt` | **652 文件 / 4855 用例 / 4853 passed / 2 skipped / 0 failed**（545.7s，含两单终版）——三轮首次跑成，较开工基线 +1 文件 +6 用例自洽，H4 首次达标 |
| 运行时复核钩子读数 | 解析 `dual-r138-a.log` review_result | 73 次：61 unexec / 12 confirmed（unexec 率 84%）——**符合预期**：钩子跑在 8080 老进程（旧代码 maxTokens 400），重启前读数不会改善 |

## 发现（只记录，不阻塞验收）

- **P2-1**｜unexec 率本身未降：验用 facts 下 after 仍 4/4 截断（推理型裁判对该类复核稳定思考 >2000 token）。本单价值在归因可观测性 + 预算底线（400→2000，诊断实验另一组 facts 1631→stop），**不是根治**。根治三条路线已入 backlog S1：按 `/v1/models` 能力探测定预算 / 换非推理裁判（§15 裁判≠运动员）/ 截断时自适应加预算重试一次。轮 139 首推。
- **P2-2**｜8080 主实例仍运行旧钩子代码（maxTokens 400）。需择机重启 8080（重启时同步落地 S1' env `RSI_MODEL_ROTATION` 加 `group/group`，一并闭环轮 137 P2-2），重启后实测验证：unexec reason 应变为「被截断（…2000）」可归因格式。
- **P3-1**｜`.self-upgrade/rejections.jsonl` +1 运行时后台行被收进 C1 提交——可追溯性可接受，但运行时产物与变更单宜分离提交（后续轮注意事项）。
- **P3-2**｜诊断实验揭示 `thinking:disabled` 对网关无效（上游忽略）——换非推理裁判需换模型 ID 而非参数开关，S1 方案 (b) 的落地成本据此上调。

## 与轮次纪律的核对

- 每轮 2 张变更单、各自独立 commit ✓；一张单一件事（C2 注释订正未并入 C1）✓；轮末全量硬项首次闭合 ✓；JSON/源码编辑全走 node 精确替换 + 命中断言（断言实际拦截 1 次缩进错误，零事故）✓；未杀/重启 8080、验用走隔离 DB ✓；未在验用后调参数刷绿（2000 保持有据值，诚实记录 unexec 率未降）✓。
