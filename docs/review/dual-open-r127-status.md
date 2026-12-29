# 双开 CodeLens 状态记录 · 轮 127 红队复核（2026-12-29）

> 依据双开文档 `docs/agent/DUAL-CODELENS-RSI-2026-12-03.md`（A 建设侧 / B 红队复核）与 `docs/review/dual-open-r124-status.md` 先例记录。

## 一、双开实例（在线）

| 实例 | 端口 | 模型 | DB | PID | 状态 |
|---|---|---|---|---|---|
| A 建设侧 | 8080 | `group/dual-agent` | `server/data/codelens.db` | 125888 | health ok · v2.88.7 · 32 tools |
| B 红队/复核 | 8081 | `group/group` | `server/data/codelens-b.db` | 124172 | health ok · v2.88.7 · 32 tools |

- 启动：`scripts/start-dual-codelens.ps1`（2026-12-29 重启）。
- 上游 magpie：`http://127.0.0.1:3425/v1`；`group/group-2` 已不在模型清单。

## 二、轮 127 收口（A 侧驱动）

- 驱动：`round_dual20_a.py --start 127 --rounds 1`（断点 RESUME messages=49），通道 `group/group`，1431.9s / 107 轮 / 124 工具调用。
- 收口提交 `c8405d2`（R127-C1：自用探针根解析锚定脚本位置 + 判据 5 条 + 破坏夹具 3/3 KILLED）；`RunVerdict=pass`，本轮新红 0。
- 轮记录：`docs/review/round127-rsi-round.md`；backlog 余 8 项。

## 三、B 红队复核（8081 / group/group）

- 会话：`6af406ef-0611-4f88-90b3-fd81f7aa8b2e`（codelens-b.db）；`POST /api/v1/agent/stream`，44.8s 收口。
- 产物：`docs/agent/artifacts/codelens-dual-r127-review-2026-12-29.sse`；复核记录 `docs/review/round127-b-review.md`。
- 结论：**REVIEW: PASS**（判据区分力 CONFIRM；受保护路径/baseline/指纹 UNEXEC——B 沙箱为 wt-b 旧工作树未读盘；根因 CONFIRM；回归风险 CONFIRM 附 4 条建议）。
- 账本：`.self-upgrade/reviews.jsonl` 追加 `ROUND-127-B-REVIEW`（verdict=pass, reviewer=codelens-8081-b-review）。

## 四、备注

- 本轮 B 复核以随附证据为准（wt-b worktree 停在 44eb780，未同步到 main a14428c）；如需现场读盘复核，需先同步 wt-b 或把 B 的 SANDBOX_ROOT 指到主仓。
- 运维侧同族修复：`1bc3acd`（defect-registrar 测试进程隔离 + checkpoint 绝对路径区内归一）、`a14428c`（守卫模块化回行数棘轮内）。
