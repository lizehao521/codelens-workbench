# 五轮总账 · 轮 136–140（主题「自己 RSI 进化自己」· v5.2）

> 汇总轮 136 → 140 连跑结果：每轮 = v5.2 一整轮闭环（① 诊断 ② 立项 ③ 逐单四步 ④ 轮验）+ 独立提交。明细见 `docs/review/round13{6,7,8,9}-rsi-round.md`、`docs/review/round140-rsi-round.md` 与 `docs/review/ledger-rounds.md` 对应段。

## §13 跨轮汇总对账表

| 编号 | 所属轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R136-C1 | 136 | 修复 | 空转 A1 + 裸奔 B1 | `GET /api/v1/rsi/reflection` 从「只认 ledger type=reflection（0 条无写入者）」改为读 `.self-upgrade/gaps.jsonl`（默认 open、`?status=` 过滤、severity→priority），保留旧读法；新判据 `rsi-reflection-controller.test.ts` 7 例（HEAD 1/7 → 7/7） | 自用中（验用）：8080 实查 `GET /reflection?limit=100` total 0 → **12** | 验收绿 · `58143d1` |
| R137-C1 | 137 | 修复 | 空转 A1 + 裸奔 B1/B2 | `dispatch-fidelity.mjs` 新增纯函数 `pickProbeModel`：预检第二跳 chat 探针不再死用硬编码 MODEL，主模型不在 `/models` 列表时换候选里第一个在列表的；新判据 `probe-model-selection.test.ts` 7 例（HEAD 0/7 → 7/7），既有 `dispatch-channel-fidelity` 35/35 零改动；`dispatch-fidelity.mjs` 1011 行净增 0 | 自用中（验用）：loop 真实预检三组对照（before 复现生产 404 → after 候选含 `group/group` 时**预检通过**、`filterServableRotation` 首次执行、ledger 0 行 aborted） | 验收绿 · `69708a3` |
| R138-C1 | 138 | 修复 | 空转 A1 + 裸奔 B1 | `review.service.ts` 复核钩子 `maxTokens` 400→2000、捕获 `finishReason`；`length` 仍判 **unexec**（不猜测、不改判通过）但 reason 点名「被截断」；新判据 `review-truncation.test.ts` 6 例（HEAD 3 红 → 6/6） | 自用中（验用）：真实 `ReviewService` + 真实 magpie 各 4 次——before 截断 400 /「不是 JSON」；after completion 2000 /「被截断 length」（unexec 率未降，修的是归因与预算底线） | 验收绿 · `2e13984` |
| R138-C2 | 138 | 精炼 | 结构债（记录方 P3-3） | `dispatch-fidelity.mjs:8` 头注释第 2 条前提在 R137 后失真，订正为「保留 primary 只是不替配置方改 MODEL」；纯注释 68→70 行 | — | 验收绿 · `207e459` |
| R139-C1 | 139 | 修复 | 空转 A1/A2 + 裸奔 B1 | prompt 组合干预（system 禁推理 + user `/nothink`，`REVIEW_PROMPT_VERSION` r6→r7）+ `runtime.ts` 读 `REVIEW_TIMEOUT_MS`（默认 15s，clamp 1s–120s，超时 reason 指向该 env）；新判据 `review-reasoning-suppression.test.ts` 5 例（HEAD 3 红 → 5/5） | 自用中（验用）：真实 `ReviewService` + magpie 6 次——**confirmed ×5 / unexec ×1**（三代对照 100% → 100% 截断 → 17%） | 验收绿 · `2a1ec3f` |
| R140-C1 | 140 | 修复 | 空转 A1/A2 + 裸奔 B1 | `update.service.ts` `applyUpdate` 写入前 `policyContentEqual(current, next)` 判等，内容不变则不产版本；`applyFromJudge` 闸命中返回 `null`；`setLessonStatus` 保守放行；该文件 392 行**零净增**；新判据 `policy-empty-spin-gate.test.ts` 6 例（HEAD 3 红 → 6/6，含反向锚 3 例） | 自用中（验用）：真实 `UpdateService` + 真实库只读副本重放重复 fail 判据——版本号 111→111、返回 null、verdict=`no-empty-version`（改前会再产同内容版本） | 验收绿 · `f7588a6` |

**合计**：6 张变更单（修复 5 + 精炼 1），全部验收绿；新增判据文件 5 个 / 新用例 31 例（7+7+6+5+6），全部「判据先行（红→绿）」；`file-size-baseline.json` ceiling **未抬一次**。

## 五轮读数推进〔每轮实跑〕

| 轮 | 开工基线 commit | 开工全量（文件/用例/passed/skipped/failed） | 轮末全量 | 交付单 | 四闸（value 条数 / file-size / code-shape / change-forms） |
|---|---|---|---|---|---|
| 136 | `1c7ba46` | 649 / 4838 / 4835 / 2 / 1（唯一红 = 本单中间版判据被扫到，非既有红） | **UNEXEC**（仅定向 7/7 + 四闸 + tsc） | R136-C1 | 6/6（31 条）/ 1583 文件 0 越线 / 0 违规 / 8/8 |
| 137 | `a40464f` | 650 / 4842 / 4838 / 2 / 2（本单 +8 行撞棘轮中间版、`check-value-metrics` 负载假红，均已澄清） | **UNEXEC**（仅定向 7/7 + 35/35 + 33/33 + 四闸 + tsc） | R137-C1 | 6/6（32 条）/ 1584 文件 0 越线 / 0 违规 / 8/8 |
| 138 | `8652b9f` | 651 / 4849 / 4847 / 2 / 0 | **652 / 4855 / 4853 / 2 / 0**（545.7s） | R138-C1 + C2 | 6/6（34 条）/ 0 越线 / 0 违规 / 8/8 |
| 139 | `5cbd799` | 652 / 4855 / 4853 / 2 / 0 | **653 / 4860 / 4858 / 2 / 0**（533.4s；首跑 1 条 `bridge-selftest` 60s 超时 flaky，复跑归零，未改判据未改 tests） | R139-C1 | 6/6（35 条）/ 1586 文件 0 越线 / 0 违规 / 8/8 |
| 140 | `d761f46` | 653 / 4860 / 4858 / 2 / 0 | **654 / 4866 / 4864 / 2 / 0**（532.0s，rc 0） | R140-C1 | 6/6（36 条）/ 1587 文件 0 越线 / 0 违规 / 8/8 |

- 轮 136、137 的**轮末全量 12 片 = UNEXEC**（如实记录）；其改动第一次被全量覆盖是在下一轮的开工基线里（137/138 段基线读数即补数）。轮 138–140 三轮轮末全量均跑成、零红，**H4 在轮 138 首次达标、139/140 保持**。
- 每轮全量差值与新增判据自洽：138 末较 137 末 +1 文件 / +6 用例（`review-truncation` 6 例）｜139 末较 138 末 +1 文件 / +5 用例（`review-reasoning-suppression` 5 例）｜140 末较 139 末 +1 文件 / +6 用例（`policy-empty-spin-gate` 6 例）。136/137 两轮因轮末 UNEXEC，差值并入下一轮基线，不做逐轮拟合。
- `tsc --noEmit`：五轮每轮 server 均 0 错（client 无改动即 UNEXEC）。

## 五轮主线（同一条链的三次收窄）

1. **R136**：先把「RSI 自己发现的缺口」变成**可见**——`/reflection` 恒空 → 接 `gaps.jsonl`（total 0 → 12）。
2. **R137**：再让「派单链入口」**能跑**——预检探针死用硬编码模型导致 206 条 aborted、`filterServableRotation` 永不执行 → `pickProbeModel` 后预检通过。
3. **R138 → R139**：沿 `gaps` 第 4 行 `/decisions` 之外的 M2 复核钩子（`agent_reviews` unexec 61%）连修两轮——先「截断可见 + 预算 400→2000」（R138），再「推理抑制 + 超时可配」（R139）；诚实读数：unexec 61% → R138 后仍 100%（转为截断、但可归因）→ R139 **17%**，且属软干预（依赖 `REVIEW_TIMEOUT_MS≈30000`）。
4. **R140**：落到 `gaps` 第 13/14 行的「π 空转」——全表实测 **111 条版本只有 4 种内容、107 条冗余**；修 Update 环节写入前判等，**只堵未来写入**，历史冗余未清理（append-only）。

## H1–H5 五轮末自检〔轮 140 收口时点〕

| 门 | 状态 | 依据 |
|---|---|---|
| H1 spec §12 端到端 1–8 步 | **UNEXEC** | 五轮均未跑 §12 八步命令 |
| H2 能力账本 verified = 100% | **未达** | 仅库内 5 / 端点未引用 20 等存量仍在（`CAPABILITY-LEDGER.md`） |
| H3 缺陷池清零 | **未达** | `.self-upgrade/gaps.jsonl` 仍多条 open（16 行） |
| H4 零红测试 | **达标（138 起保持）** | 轮 138/139/140 轮末全量 0 failed；一个载荷 flaky 已如实记录并复跑归零 |
| H5 判据塔覆盖率 ≥ 95% | **UNEXEC** | 五轮均未测 |

硬门槛未全绿 → **不进入 §14.2 软收敛**，也不触发停机确认。

## 五轮末剩余 backlog（汇总去重）

- **S1** 轮 136/137 轮末全量 UNEXEC（已由下轮基线补数，不再另补）。
- **S2** π 空转的历史存款：107 条同内容版本未清理（append-only，需另立清理单 + baseline 重锚）。
- **S3** 基线漂移：实测 914 文件 / 219 偏差（阈值 3）→ `.self-upgrade/baseline.json` 待重锚（`gaps` 第 1 行）。
- **S4** `.self-upgrade/decisions.jsonl` 唯一 1 条 `action=halt` 与 `decision=retry`/`verdict=undecidable` 语义矛盾（`gaps` 第 4 行）。
- **S5** `gaps.jsonl` 仍 16 行、多条 open：第 7 行 `TRACE_ENABLED`/`OBSERVABILITY_ENABLED` 文案不一；第 10/11 行开关写入未生效；第 12 行 traces 列表 0 无 span；第 15 行 `STREAM_IDLE_TIMEOUT` 待 `.env` 补 `UPSTREAM_TIMEOUT_MS=300000` / `STREAM_IDLE_TIMEOUT_MS=600000` 后验证。
- **S6** 记录方环境：`REVIEW_TIMEOUT_MS≈30000`（R139 读数依赖）未入 `env.ts` schema；`RSI_MODEL_ROTATION` 加 `group/group`；`resolve-model.ts` `.env` 死分支；`scheduler.service.ts:56` 默认轴仍指向网关不存在模型。
- **S7** `agent.verify --package=root` 的 `check:config` FAIL：`server/.env` `TRIAL_BASE_URL=http://127.0.0.1:3425/v1` 与源码 `http://1.92.150.5:8787/v1` 不一致（属本机配置事实，五轮未动）。
- **S8** 工作树残留：`.self-upgrade/backlog.json.lock`（0 字节，未跟踪）；`.tmp-r134/`、`.tmp-r136/` 临时目录不入库。
- **S9** R140 空转闸只堵「Update 写入」，上游 judge 重复产出同一判据的失败 lesson 仍每次落库（未去重，`policy_injections` 仍留痕）——若要把「π 空转」根治到源头，下轮候选。
