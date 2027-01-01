# 模型基线对照（2027-01-01 · R-NEXT2-②）

> 口径：温度 0.3、`reasoning_effort=high`、native 通道；串行、每模型 ≤2 次小请求（纯文本 + tools 形态），任一 429/200109 即止、不重试、不并发、不伪造读数。
> 探测端点：http://127.0.0.1:3425/v1 · 复算命令：`node scripts/model-baseline.mjs --out=docs/review/model-baseline-20270101.md` · attribution=human。

| 模型 id | 状态 | 请求数 | 真实读数 |
|---|---|---|---|
| group/group | UNEXEC | 1 | HTTP 404 · 67ms · UNEXEC · magpie knows no model "group/group" Name a model as provider/model (as /v1/models lists it), a routing group's id or name, or a bare model id (one served by several providers goes to the group magpie found for it, else to the first of them in the Providers order); it has nvidia/bigcode/starcoder2-15b, nvidia/fastino/gliner2-pii, nvidia/google/gemma-3-12b-it, nvidia/google/gemma-3-4b-it, nvidia/minimaxai/minimax-m3.1-flash, nvidia/moonshotai/kimi-k3.1-pro, nvidia/nvidia/ai-synthetic-video-detector, nvidia/nvidia/cosmos-reason2-8b, nvidia/nvidia/ising-calibration-1.5-31b, nvidia/nvidia/llama-3.1-nemoguard-8b-topic-control, nvidia/nvidia/llama-3.1-nemotron-safety-guard-8b-v3, nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning, nvidia/nvidia/nemotron-3-ultra-550b-a55b, nvidia/nvidia/nemotron-3.5-bolt-e4b, nvidia/nvidia/nemotron-3.5-decision-8b, nvidia/nvidia/nemotron-3.5-lightning-30b-a3b, nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b, nvidia/nvidia/nvclip, nvidia/nvidia/riva-translate-4b-instruct-v2, nvidia/poolside/laguna-xs-2.1, nvidia/qwen/qwen4-35b-a3b, nvidia/stepfun-ai/step-5-preview, nvidia/thinkingmachines/inkling-2-mini |
| auto/deepseek-v4.1-flash-free | UNEXEC | 1 | HTTP 404 · 9ms · UNEXEC · magpie no longer serves "group/auto-deepseek-v4-1-flash-free": it was the routing group magpie found for a model, and no provider in magpie serves that model now (nearest now: nvidia/minimaxai/minimax-m3.1-flash, nvidia/nvidia/llama-3.1-nemotron-safety-guard-8b-v3, nvidia/nvidia/riva-translate-4b-instruct-v2); pick another model for this conversation in the agent (in Codex, the model menu under the message box), or add back a provider that serves it |
| opencode-zen/deepseek-v4.1-flash-free | UNEXEC | 1 | HTTP 404 · 6ms · UNEXEC · OpenCode Zen is switched off in Magpie, so "opencode-zen/deepseek-v4.1-flash-free" is not served; switch it on again in Magpie's Providers to use it |

## 结论

- 仅记录本次真实读数；UNEXEC 项见 docs/review/blocked-register.md，待用户提供有额度上游后复算。
