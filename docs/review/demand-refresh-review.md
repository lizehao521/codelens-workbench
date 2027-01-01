# 需求侧闭环② · 账本回灌建议收官记录（2027-01-02 · R144-C1）

> 来源：需求侧闭环 L3 竞技场 🥈②（`docs/review/demand-closure-review.md`），① 已落地（`5d7a211` 等）。本单以 v5.2 规范组装发给 CodeLens（`codelens-run/demand-phase2-prompt.md`），会话 `75d89ca4` 在 00:04 刚开流、0 工具调用处因宿主回收 8080 中断，随后 magpie 3425 两模型 chat 均超时（HTTP 000），由 M2 本地接管完成。

## 落地与读数

| 产物 | 读数 |
|---|---|
| `scripts/lib/demand-refresh.mjs` + `scripts/demand-refresh.mjs` | 只读派生 `docs/review/demand-refresh-proposal.md`；`--check` 逐字节一致；`writes=[]`（绝不自动改写 `gaps.jsonl` / `CAPABILITY-LEDGER.md`） |
| `server/tests/scripts/demand-refresh.test.ts` | 判据先行红→**5/5 绿**（核销必须带判据证据、新增 ≤3、漂移可复算、不写人所有台账） |
| `docs/review/demand-refresh-proposal.md` | **核销候选 9 条**（open gap 有既有判据覆盖，待人工核销）｜**新增草案 3 条**（BLK-01 / BLK-02 / LEDGER-DRIFT，待人工确认）｜`CAPABILITY-LEDGER` 漂移 **9 天**（2026-12-24 → 2027-01-02），复检 `npm run ledger:scan -- --json` |
| `docs/review/demand-snapshot.md`（终版校准） | **2057 代码文件 / 264432 行**（跟踪 3299）；gaps 15 / open 12 / 停滞 **13 天**；`--check` PASS |

三判据文件合计 **23/23 绿**，四闸全 PASS（`--base=c018f04`），既有账本（`demand-snapshot` / `check-demand-necessity` / `blocked-register` / `deferred-queue` / `check-defects`）与 tsc 全 PASS。

## 与三闸体系的关系

**需不需要（R143-C1）→ 能不能做（R141-C1）→ 怎么做（v5.2）**，本单补上第四环：**账本怎么回流**——把静止的 gaps 与能力账本变成可复算的「核销/新增建议」，但坚持人所有台账只给建议、不自动改写（append-only 纪律）。

## 剩余与交接

- **人工动作**：9 条核销候选与 3 条新增草案需人工确认后写入 `gaps.jsonl`；能力账本需真实跑 `npm run ledger:scan -- --json` 刷新（本单未伪造新扫描）；H1/H5 仍 UNEXEC、H2/H3 仍未达。
- **上游状态**：magpie 3425 `group/group` / `doubao-work/doubao-2.2-turbo` 在 01:30 前后 `/v1/models` 可回但 chat 超时（HTTP 000）；未密集重试。8080 已重拉（`2pQmR6`）待上游恢复。
- **push**：本地 `main` 领先 `origin/main` 15 笔，未推送（未授权，代理曾 502）。
