# H2 能力账本真扫与 R144 核销证据复核收官（2027-01-02 · R146-C1）

> 来源：需求侧闭环 ①②③ 收官后唯一未真跑的 H2 能力账本刷新与 9 条核销候选证据复核（`codelens-run/demand-h2-prompt.md` + v5.2 全文）。CodeLens 会话 `00323d74`/`56622823`/`1feef656` 连续 3 次 `UPSTREAM_EMPTY`（0 token 空转 4.7–5 分钟），doubao 切换会话另遇 403（provider 模型勾选不匹配）；按预案停止试模型，M2 本地接管完成。

## 落地与读数

| 产物 | 核验 |
|---|---|
| `scripts/lib/h2-capability-refresh.mjs` + `scripts/h2-capability-refresh.mjs` | 真跑 `node scripts/review/scan-capabilities.mjs --json` 与定向 `vitest --reporter=json --outputFile`，只读派生 `docs/review/h2-capability-refresh.md`；`writes=[]`，不改写 `CAPABILITY-LEDGER.md` / `gaps.jsonl` |
| `server/tests/scripts/h2-capability-refresh.test.ts` | 判据先行红→**5/5 绿**（attribution=human） |
| `docs/review/h2-capability-refresh.md` | 工具注册 30 / 文件 29 / 未注册 0；路由挂载 24/24；调度器 8；CLI 120/46；接线 534 / 仅测试 5 / 零引用 1；端点 94 / 引用 74 / 未引用 20；死导出 3、客户端死导出 8；类方法 129 / 零引用 0。能力账本距 2026-12-24 漂移 **9 天**（复检 `npm run ledger:scan -- --json`，未伪造新扫描） |
| R144 九条核销候选 | 判据文件存在 4/4、定向 vitest **27/27** → **9/9 证据成立**，全部标「待人工确认」，不自动核销 |

随本单新增 3 个代码文件，三本派生报告（`demand-snapshot` / `demand-refresh-proposal` / `code-debt-snapshot`）按稳定化口径同步校准：终版 **2063 代码文件 / 264835 行**，`--check` 全 PASS；四闸全 PASS；基因库按 5 步清单回写（快照 `gene-pool.md.20270102-h2.bak`）。

## 剩余与交接

- **人工待办**：9 条核销候选证据已成立，待人确认后写入 `gaps.jsonl`；3 条新增草案待确认；`CAPABILITY-LEDGER.md` 需真正跑 `npm run ledger:scan` 更新扫描日期与读数（本单只给真扫读数，未改账本历史行）；H1/H5 仍 UNEXEC、H2/H3 仍未达（虽有真扫读数，账本未刷新故不声称 H2 达标）。
- **上游**：短探针 200 但 20KB agent 请求连续 0-token 空转，属 magpie 路由组/上游稳定性问题；8080（`bXq11b`，`group/group`）仍健康，无活跃 agent 任务。
- **push**：本地 `main` 领先 `origin/main` 20 笔，未推送（未授权，代理曾 502）。
