# 轮 140 · 自己 RSI 进化自己（五轮连跑第 5 轮 · 收官）· 互审（诊断 → Update 环节空转闸）

- 基线 `d761f46`（main）。v5.2 完整轮，靶区 S1（gaps 第 13/14 行：π 版本原地空转）。本轮另需给出五轮 136–140 总账。
- 本轮底线：动 Update 语义保持「内容不变 ⇒ 不产版本」且**不得过宽**（真实变化仍照常产版本）。

## 开工 6 步

1. 读账本 + gaps.jsonl 第 13/14 行（π v18–v21 四条版本 policy_json 同 sha256 `f5aff3bf6a7a`，70 分钟内零内容变化）+ `crossgen-reconcile.ts` 的 `policyContentEqual`。
2. 基线：tsc 0 错；全量 12 片 **653 文件 / 4860 用例 / 4858 passed / 2 skipped / 0 failed**；既有红 0。
3. 定轮次：五轮连跑 136–140，本轮 140（收官）。
4. 判模式：互审（存量 Update 环节）。
5. 每单四步：C1 一张（空转闸：写入前内容判等）。
6. 收尾：账本 / 主日志 / 本文件 / 轮末全量 / 五轮总账。

## ① 诊断

### 全表实测（真实库 `server/data/codelens.db` 只读副本，`.tmp-r136/out/r140-dogfood.json`）

| 读数 | 值 |
|---|---|
| `policy_versions` 总行数 | **111** |
| 不同 `policy_json` 内容（sha256 前 12） | **4** |
| 重复内容版本（冗余行） | **107**（96.4%） |
| 同内容分组 | `37673bc7ec84` v1–v6（6 条）｜`f5aff3bf6a7a` v7–v39（33 条）｜`f153e2523266` v40–v59（20 条）｜`5ee4901e63a3` v60–v111（52 条） |

**结论**：空转不是 v18–v21 的局部现象，而是**全局形态**——111 个版本只有 4 种内容，每跑一次 judge 就追加一条与父版本内容完全相同的 π 版本。版本号在涨、策略一字未变，「Update 环节」的自我迭代实际是空操作。

### 根因

`server/src/services/agent/update.service.ts:240` `applyUpdate`：`next` 由 `mergeLessons`（去重后可能与原 lessons 全等）+ 阈值合并构造，随后 `:250` **无条件** `commitVersion`。`rollbackTo` 侧已有 `policyContentEqual(target, current)` 去重（`:329`），`applyUpdate` 侧缺同款闸。`policy_content` 判等纯函数 `policyContentEqual` 早已存在（`governance/crossgen-reconcile.ts`，88 行），复用即可。

### 空转 / 裸奔

- **A1**｜`update.service.ts` `applyUpdate`｜内容无变化的写入仍产新版本（实测 111 条里 107 条冗余）｜修复：写入前内容判等。
- **A2**｜`update.service.ts` `applyFromJudge`｜闸命中后返回值与「不产版本」语义未对齐（返回 Policy 而非 null）｜修复：以版本号前后比对返回 null。
- **B1**｜无判据锁「空转闸」的正向（内容不变 ⇒ 不产版本）与反向（真实变化 ⇒ 照常产版本，闸不得过宽）｜补闸：新判据 6 例。

### 闸三问

- A1 → 判据=`policy-empty-spin-gate.test.ts` 6 例红→绿；闸门=tsc + 四闸 + 轮末全量；账本=主日志 + ledger-rounds + value-check + CAPABILITY 附行。
- A2 → 判据=同上（`applyFromJudge` 重复驱动返回 null 一例）；闸门=同上；账本=同上。
- B1 → 判据=同上（反向锚 3 例：新经验 / 阈值变化 / setLessonStatus 保守放行）；闸门=不适用 · 理由：随全量跑；账本=同 A1。

## ② 变更单

| 编号 | 类型 | 来源 | 位置 | 自用回路 | 闸三问 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|---|
| R140-C1 | 修复 | A1+A2+B1 | `update.service.ts:248` | Update 环节；痕迹 `r140-dogfood.json` | 判据=6 例红→绿；闸门=tsc+四闸+轮末全量；账本=五件 | HEAD 3 红 → 6/6；真实库重放版本 111→111 不产版本 | commit:d761f46 | 验收绿 |

## ③ 执行 R140-C1

- ① 判据/红：新增 `server/tests/policy-empty-spin-gate.test.ts` 6 例（attribution=human，3797 字节）。红（实现=HEAD）**3 红 / 3 绿**：重复同一条经验第二次版本号仍涨、空增量 `applyUpdate({})` 仍产版本、`applyFromJudge` 重复驱动返回 Policy 而非 null；3 绿 = 反向锚（新经验 / 阈值变化 / setLessonStatus 保守放行——闸不得过宽）。
- ② 实现到绿（`update.service.ts` 4 处局部替换，392 行**零净增**）：`applyUpdate` 在 `commitVersion` 前加 `if (!increment.setLessonStatus && policyContentEqual(current, next)) return current;`；`applyFromJudge` 侧以版本号前后比对，闸命中返回 `null`（与「不产版本」同义）。**行数棘轮**：该文件 ceiling 392（`scripts/file-size-baseline.json`），加闸同时等量压缩注释/合并语句，`multiStatementLines` 保持 1，`check-file-size` / `check-code-shape` 均 rc 0。绿 **6/6**；连带回归 8/8、12/12、7/7、5/5、7/7、9/9 全绿；tsc server 0 错。
- ③ 自用验用：见下节。
- ④ 对账：验收绿；模型=执行 GLM-5.4 / 验证=同模型切视角（机器读数：红绿 JSON + dogfood JSON + 全量 summary）。

### 自用回路与自用痕迹

- 环节：每次 judge 判决后的 Update 环节（`applyFromJudge` → `applyUpdate` → `commitVersion`）。
- 触发：`node node_modules/tsx/dist/cli.mjs ../.tmp-r136/r140-dogfood.mts`（cwd=`server`）——对真实库 `server/data/codelens.db` 的**只读副本**，用真实 `UpdateService` 重放同一条 fail 判据（`budget.efficiency`，其经验已在 π 里）。
- 产出（改后）：

| 读数 | 改前（HEAD 语义） | 改后（工作树） |
|---|---|---|
| 重放后版本号 | 111 → 112（再产同内容版本） | **111 → 111** |
| 版本行数 | 112 | **111** |
| `applyFromJudge` 返回 | Policy | **null** |
| verdict | — | **`no-empty-version`** |

- **诚实读数**：本单只堵「未来写入」的空转，**不清理历史 107 条冗余版本**（append-only 账本，历史不可改）；如要压缩需另立清理单（记 backlog S1）。
- 痕迹位置：`.tmp-r136/out/r140-dogfood.json`（2104 字节，150 行；含 `duplicateContentGroups` 四组与 `replay` 读数）。

## ④ 验收

- 定向：`policy-empty-spin-gate` **6/6**（HEAD 3 红 → 工作树 6/6）；连带 `update-closed-loop` 8/8｜`policy-rollback` 12/12｜`judge-policy-loop` 7/7｜`judge-layer-coverage` 5/5｜`judge-replay` 7/7｜`lesson-budget` 9/9 全绿。
- tsc：server 0 错。
- 四闸（提交 `f7588a6` 后当场复跑真读数）：`check-file-size` 1587 文件 / 1587 未超上限 / 0 越线（rc 0）｜`check-code-shape` 686 文件 / 215 条基线条目 / 违规 0（rc 0）｜`check-value` 6/6，**36 条**（V1–V9，V2 = since=R10-C1 起 14 张变更单三问齐备）｜`check-change-forms --base=d761f46` **8/8**（F3 base=d761f46 新增行 1 张变更单三问齐备｜F4 判据先行 1 src ↔ 1 测试 1/1｜F7 符号命中 1/1｜F5 since=R12-1 起 12 张单回滚点合规）。
- 另注：`agent.verify --package=root` 唯一脚本 `check:config` FAIL——`server/.env` 的 `TRIAL_BASE_URL=http://127.0.0.1:3425/v1`（本机 magpie）与源码里的 `http://1.92.150.5:8787/v1` 不一致；属本机配置事实而非本轮改动，未动（记 S8）。
- 轮末全量：见「轮末全量」节。

## 轮末全量

**654 文件 / 4866 用例 / 4864 passed / 2 skipped / 0 failed**（532.0s，12 片并发，`r140final`，rc=0；`.tmp-r136/out/r140final.{rc,summary.json,log}`）。较开工基线（653 / 4860 / 4858 passed / 2 skipped / 0 failed）正好 **+1 文件 / +6 用例** = 唯一新增 `server/tests/policy-empty-spin-gate.test.ts` 6 例，数字自洽。本轮新红 0；既有红 0。**H4 达标**。

| 标记 | 文件 | 用例 | passed | skipped | failed | 耗时 | rc |
|---|---|---|---|---|---|---|---|
| 开工基线（轮 139 轮末） | 653 | 4860 | 4858 | 2 | 0 | 532987ms | 0 |
| `r140final`（终版） | **654** | **4866** | **4864** | 2 | **0** | 532003ms | 0 |

## 剩余 backlog

- **S1** 历史 107 条冗余 π 版本未清理（append-only，需另立清理单 + baseline 重锚）。
- **S2** 基线漂移（实测 914 文件 / 219 偏差，远超阈值 3）待重锚。
- **S3** `.self-upgrade/decisions.jsonl` 唯一 1 条 `action=halt` 与 `decision=retry`/`verdict=undecidable` 语义矛盾。
- **S4** 复核 unexec 残余 ~17%（R139 软干预偶发多想）。
- **S5**（记录方）8080 env 加 `REVIEW_TIMEOUT_MS`（建议 30000）+ 上游空闲超时 `UPSTREAM_TIMEOUT_MS=300000`/`STREAM_IDLE_TIMEOUT_MS=600000` 待验证（gaps 第 15 行）。
- **S6** `REVIEW_TIMEOUT_MS` 迁入 `env.ts` schema；gaps 第 7 行 `TRACE_ENABLED` 与 `OBSERVABILITY_ENABLED` 文案不一；gaps 第 10/11 行开关写入未生效复核；traces 列表为 0 未见 span（gaps 第 12 行）。
- **S7** 存量：`resolve-model.ts` `.env` 死分支｜gap→题机械通道｜`:213` 用例名｜gaps 缺 status｜`/decisions` halt｜scheduler 硬编码默认。
