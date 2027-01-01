# 模型基线对照（2027-01-01 · R-NEXT2-②）

> 口径：温度 0.3、`reasoning_effort=high`、native 通道；串行、每模型 ≤2 次小请求（纯文本 + tools 形态），任一 429/200109 即止、不重试、不并发、不伪造读数。
> 探测端点：http://127.0.0.1:3425/v1 · 复算命令：`node scripts/model-baseline.mjs --out=docs/review/model-baseline-20270101.md` · attribution=human。

| 模型 id | 状态 | 请求数 | 真实读数 |
|---|---|---|---|
| group/group | OK | 2 | HTTP 200 · 2047ms · 37 tok (18.1 tok/s) · reasoning 106 · content 35；tools: HTTP 200 · stop |
| nvidia/qwen/qwen4-35b-a3b | OK | 2 | HTTP 200 · 1055ms · 46 tok (43.6 tok/s) · reasoning 156 · content 31；tools: HTTP 200 · stop |

## 结论

- 仅记录本次真实读数；UNEXEC 项见 docs/review/blocked-register.md，待用户提供有额度上游后复算。
