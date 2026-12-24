# 轮 10 诊断与执行记录 · 靶区：主动型子系统（A 例行任务 / B 工作提案 / cron 判据）

> 轮次：10（2026-12-22）· 模式：混合（诊断 → 修复/增强）
> 靶区自主选定：`server/src/services/routine/`、`server/src/services/proactive/`、`server/src/services/work/`、
> `server/src/services/rsi/cron.ts`（主动型子系统的调度面 + cron 判据；轮 1-9 未深度处理）。
> 已核验未与轮 1-9 重叠：轮 1 是 `cross-generation-*` 判据塔，轮 2 是 judge/网关，轮 5 是 agent 主循环，
> 轮 6-8 是 post-sync-verify，轮 9 是 scripts/ 闸门层；本子系统只在轮 1 的 cron.ts 引用链上被间接提到（未被审）。

---

## 阶段一 · 双清单（双循环互审）

### 方向一（以代码逻辑审代码质量 → 质量空转 / 假绿）

| 编号 | 严重度 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R10-Q1 | 高 | `server/src/services/rsi/cron.test.ts:56-66` | 用例名写「dom 与 dow 同时限定时的『或』语义」，注释写「应命中周一」，但断言只查 `getDate()===15`。AND 语义下下一命中是 **2026-06-15**（周一且 15 日）——`getDate()` 同样 ==15，断言照样绿。OR 语义下下一命中应是 **2026-01-15 09:00** | 判据塔的命门（OR 语义）从未被验证：把 OR 改回 AND 也全绿（假绿），R10-L1 的缺陷因此长期不可见 | 断言改为整时刻 `getTime()` 对比（2026-01-15 09:00），并加「必须是 AND 会得到的 2026-06-15 之外」的反例；再补 `nextCronTimeFromExpr` 与 `parseCron+nextCronTime` 同口径锁 |
| R10-Q2 | 中 | `server/src/services/proactive/run-target.ts:33-52` `resolveRunTarget` | 全仓 grep：`resolveRunTarget` / `ROUTINE_PROVIDER` / `ROUTINE_MODEL` 只在 run-target.ts 自身出现，**tests 0 命中**。4 条解析链（env 显式 → 最近会话 → registry 首个 → 占位）与「永不抛」契约全靠口口相传 | 主动型 run（A 例行任务 / B 提案 approve）「用哪个模型跑」全靠它；配错/改坏没有任何用例会红（不可验证=默认可疑） | 新增 `server/tests/proactive-run-target.test.ts`（表驱动）；覆盖 env 全配 / 只配 provider→defaultModel / 未知 provider 忽略 / 最近会话命中 / 最近会话 provider 未知→registry 首个；占位分支不可达（registry 静态 9 家）在注释注明 |
| R10-Q3 | 中 | `server/src/services/proactive/budget.service.ts:25-39,64-84` + `server/tests/proactive-routines-routes.test.ts` 预算闸 describe | 预算闸只测了「超限(120/100)」「0=不限」「默认 50000」「跨日重置」。**未测**：`used === limit` 边界（实现是 `>=`）、非法 env（`abc` / `-5`）回落默认、小数上限取整（`100.9`→100） | 把 `>=` 改成 `>` 的变体不会红（边界未被钉住）；env 非法时 fail-safe 的口径无判据 | 在预算闸 describe 补 3 条边界用例（等值耗尽 / 非法 env 回落 50000 / 小数取整） |

### 方向二（以代码质量审代码逻辑 → 逻辑裸奔）

| 编号 | 严重度 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R10-L1 | 高 | `server/src/services/rsi/cron.ts:94-123` | `parseCron` 返回的 `CronSchedule` **不含** `domRestricted/dowRestricted`；`nextCronTime` 的兼容分支 `(schedule as CronScheduleInternal).domRestricted === undefined ? { ...schedule, domRestricted: false, dowRestricted: false } : ...` 把「未知」当「两字段都是 `*`」→ `dayMatches` 走 `domHit && dowHit`（AND）。而文件头文档写的是「dom 与 dow 同时被限定（非 `*`）时按『或』处理（任一命中即可），cron 通行语义」。生产路径：`scheduler.service.ts:187` `parseCron(cronExpr)` → `:204` `nextCronTime(schedule, new Date())`。对照：`routine.service.ts` 走 `nextCronTimeFromExpr` → `parseCronInternal` 保留标记 → 正确。**同一份 cron 语义在两条入口分叉** | 用户配 `RSI_CRON='0 9 15 * 1'`（15 日或周一）：实际按「15 日**且**周一」调度 = 2026 年只命中 6-15 等少数几天（每年 ~1-2 次）而不是每周一 + 每月 15 日；触发频率静默塌缩。参数是用户可配的、症状是「调度没跑」，极难现场发现 | 把 `domRestricted?/dowRestricted?` 提升进 `CronSchedule`（可选、缺省 false 以兼容手搓对象），`parseCron` 填上；`nextCronTime` 直接读字段、删掉「未知→false」兼容分支；`parseCronInternal` 复用 `parseCron`（消掉一份重复解析）。**不动 protected 的 scheduler.service.ts**——修 cron.ts 后它自动走对 |
| R10-L2 | 中 | `server/src/services/proactive/proactive-runner.service.ts:74-95` | `onSettled` 的契约注释写「异常被吞掉不影响主流程」，但 `req.onSettled?.(...)` 写在 `.then()` 里：**回调自己抛错**会进入 `.catch()` → 再调一次 `req.onSettled?.({started:false,...})`；第二次仍可能抛 → unhandledRejection。真正「吞掉」的代码不存在 | 一个回调里的 DB 错误（如 markDone 抛）会让回调被调两次（「成功了」+「失败了」各一次），且把「成功」事实污染成「失败」；契约与实现相反 | 抽 `notifySettled(req, result)`：try/catch 包住、只调一次；`.then`/`.catch` 两处都走它 |
| R10-L3 | 中 | `server/src/services/work/work-proposal.service.ts:197-224` `approve()` | `decide(id,'approved')` 先把状态改成 approved → `await this.runner.start(...)` **没有 try/catch**。`start` 抛错（而非返回 `started:false`）时：状态停在 `approved`、无 reopen、run 也没发生；再 approve 会 409「已处理」→ 提案永久卡死。对照：`routine.service.tick()` 把 `runner.start` 包在 try/catch 里；approve 的 `started:false` 分支也记得 reopen | 异常路径的状态机洞：既丢提案又丢 run，且无法自愈（与「不卡在已批准但什么都没发生」的设计意图相反） | try/catch 包住 `runner.start` → 走与 `started:false` 相同的 `reopen` + 抛 500；补一条「start 抛错 → 500 且状态回 pending」用例 |
| R10-L4 | 中 | `server/src/services/routine/routine.service.ts:104-122`（`update`）、`:148-172`（`runNow`） | `nextRunAt` 语义不变量没锁死：`create(enabled:false)` → `nextRunAt=null`（用例断言「不排程」），但 ① `update({enabled:false})` 走 `patch.nextRunAt = current.nextRunAt`（保留旧值，非 null）；② 当前 disabled 时 `update({cron})` 走 `else if (patch.cron)` → 拿新表达式写 nextRunAt；③ disabled 时 `runNow` 的 `markRun` 也会写 nextRunAt。同一字段三种口径 | 对外视图（RoutineView.nextRunAt）对 disabled 条目声称「下次运行时间」→ 用户/前端误读（且 `create` 说好的是 null）；`listDue` 有 enabled=1 过滤故**无触发风险**，属契约裸奔而非泄漏 | 锁死不变量「enabled=false ⇒ nextRunAt=null」：update(enabled:false)→null；disabled 下改 cron 不写 nextRunAt；runNow 对 disabled 条目 markRun(null)。补 3 条用例钉住 |

### 咬合对账（空转 ↔ 裸奔 互喂）

| 咬合 | 说明 |
|---|---|
| Q1 ↔ L1 | 同一个缺陷的两面：L1 是逻辑裸奔（parseCron 丢标记 → AND），Q1 是假绿（改回 AND 也全绿）。**先改 Q1 使测试变红（红→绿）**，再修 L1 使其转绿——两条单互为红绿对照 |
| Q2 ↔ L1/Q1 | 同一病灶的「判据缺位」：cron 的判据没拴命门（Q1），run-target 的判据整个缺席（Q2）。Q2 补表驱动判据把 `resolveRunTarget` 4 条链钉死（不可验证 → 可验证） |
| L2 ↔ Q2 | runner 的 `onSettled` 契约只写在注释里、无测试（Q2 同款病）；L2 修复同时补「回调抛错只调一次」用例 |
| L3 ↔ L4 | 同属「异常/边界路径的状态机裸奔」：approve 抛错卡 approved（L3）、routine 的 disabled/nextRunAt 三口径（L4）。各补用例 |
| Q3 ↔ L4 | 预算闸边界与 nextRunAt 契约都是「字段语义未锁死」：Q3 把 `>=` 边界与 env 非法回落钉住，L4 把 enabled↔nextRunAt 不变量钉住 |

### 三问（判据 / 闸门 / 账本）

| 项 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| R10-L1/Q1 | 新增整时刻断言（OR=2026-01-15 09:00，AND=2026-06-15 反例）+ 两入口同口径 | cron.ts `dayMatches`（修后读 parseCron 的 restricted 标记） | 无（纯函数，判据即账本） |
| R10-L2 | 新用例：onSettled 抛错 → 只调 1 次、不 unhandled | `notifySettled` try/catch | 失败留 `console.warn`（既有） |
| R10-L3 | 新用例：runner.start 抛错 → 500 + status 回 pending | approve 的 try/catch → reopen | proposals 表 status（reopen 后回 pending 可查） |
| R10-L4 | 3 条新用例：disable→null / disabled 改 cron→null / disabled runNow→null | `update`/`runNow` 的 nextRunAt 赋值 | routines 表 nextRunAt 列 |
| R10-Q2 | 新测试文件表驱动（≥5 分支） | — | — |
| R10-Q3 | 3 条预算边界用例 | `readDailyBudget` 的 `>=` / `dailyTokenBudgetLimit` 回落 | budget() 读数 |

### 变更单表（轮 10）

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据（可测） | 回滚点 |
|---|---|---|---|---|---|---|
| R10-C1 | 修复 | 裸奔 L1 | `server/src/services/rsi/cron.ts` | parseCron 丢 restricted → nextCronTime 双限定按 AND；→ parseCron 保留标记、nextCronTime 读字段 | `nextCronTime(parseCron('0 9 15 * 1'), 2026-01-12 09:00) === 2026-01-15 09:00`；既有 6 用例全绿 | 写前 .bak（cron.ts） |
| R10-C2 | 修复 | 空转 Q1 | `server/src/services/rsi/cron.test.ts` | 假绿断言（只查 date=15）→ 整时刻断言 + AND 反例 + 两入口一致 | 改前红（1 failed）、改后绿（7/7） | 写前 .bak（cron.test.ts） |
| R10-C3 | 增强 | 裸奔 L2 | `server/src/services/proactive/proactive-runner.service.ts` | onSettled 抛错 → 二次调用/契约违背；→ `notifySettled` 只调一次并吞错 | 新用例：回调抛错 → 仅 1 次调用；正常 → 1 次且 started=true | 写前 .bak |
| R10-C4 | 增强 | 裸奔 L3 | `server/src/services/work/work-proposal.service.ts` | runner.start 抛错 → 卡 approved；→ reopen + 500 | 新用例：start 抛错 → 500、list('pending')=1、list('approved')=0 | 写前 .bak |
| R10-C5 | 修复 | 裸奔 L4 | `server/src/services/routine/routine.service.ts` | disabled 仍有 nextRunAt（三口径）；→ 不变量 enabled=false ⇒ nextRunAt=null | 3 条新用例 + 既有 12 用例全绿 | 写前 .bak |
| R10-C6 | 增强 | 空转 Q2 | `server/tests/proactive-run-target.test.ts`（新） | resolveRunTarget 0 测试 → 表驱动 5+ 分支 | 5+ 用例绿（改前 0 覆盖） | 新文件 |
| R10-C7 | 增强 | 空转 Q3 | `server/tests/proactive-routines-routes.test.ts` | 预算边界未测 → 补 used===limit / 非法 env / 小数取整 | 3 条新用例绿（`>=`→`>` 变异必红） | 写前 .bak |

---

## 阶段二 · 执行与红→绿（逐张单）

| 单 | 红（改前） | 修 | 绿（改后） |
|---|---|---|---|
| R10-C2/Q1 | `cron.test.ts` 整时刻断言：`1 failed | 5 passed`（期望 1768438800000=2026-01-15 09:00，实收 1781485200000=2026-06-15 09:00）。同文件两入口同口径用例红：`nextCronTimeFromExpr`=1768438800000 vs `parseCron+nextCronTime`=1781485200000 | 测试改真命门 | 7/7 |
| R10-C1/L1 | 同上一行（同一红） | `CronSchedule` 增可选 `domRestricted?/dowRestricted?`；`parseCron` 填标记；`nextCronTime` 直接读（删「未知→false」分支）；`parseCronInternal` 复用 `parseCron`（消掉重复解析）。**不动 protected 的 scheduler.service.ts** | 7/7（连带生产路径自动修正） |
| R10-C3/L2 | 新 `tests/proactive-runner.test.ts`(4)：临时回退实现实跑 `1 failed | 3 passed` + `Unhandled Rejection: hook boom`；`calls`=2（true+false 各一次） | `notifySettled(req,result)` try/catch 只调一次；`.then`/`.catch` 都走它 | 4/4 |
| R10-C4/L3 | `proactive-proposals.test.ts` 新用例：`1 failed | 12 passed`（裸 `Error: runner exploded`，非 500；状态卡 approved） | `approve()` 包 try/catch → `reopen` + AppError 500（与 started=false 同构） | 13/13 |
| R10-C5/L4 | `proactive-routines.test.ts` 新 3 用例：`3 failed | 12 passed`（禁用后仍 1772758800000 / disabled 改 cron=1772742600000 / disabled runNow=1772758800000） | `update`：enabled:false→null；disabled 改 cron→null；enabled:true→重算；`runNow` 加 `scheduleNext(row)`（disabled→null） | 15/15；连带 routes(11)+wiring(5)=29/29 |
| R10-C6/Q2 | 新 `tests/proactive-run-target.test.ts`(7) characterization；**变异探针**（忽略 ROUTINE_MODEL）→ `1 failed | 6 passed`（① 得 o1-preview）→ 还原 sha256 一致 | 表驱动 7 判据 | 7/7 |
| R10-C7/Q3 | `proactive-routines-routes.test.ts` 新 3 用例；**变异探针**（`>=`→`>`）→ 边界用例红、既有 120/100 用例仍绿（缺口真实）→ 还原 sha256 一致 | 3 边界判据（used===limit / 非法 env / 小数取整） | 11/11 |

### 文件 / 备份 / 回滚点

- 改动：`cron.ts`(169 行)、`cron.test.ts`(74)、`proactive-runner.service.ts`(112)、`work-proposal.service.ts`(268)、`routine.service.ts`(270)、`proactive-routines.test.ts`(266)、`proactive-proposals.test.ts`(242)、`proactive-routines-routes.test.ts`(215)、`proactive-runner.test.ts`（新，99）、`proactive-run-target.test.ts`（新，88）、`docs/review/round10-proactive.md`。
- `run-target.ts`、`budget.service.ts` 探针后已还原（sha256 与备份一致）；`docs/review/round9-gate-wiring.md` 被 EOL 归一误伤 → 按备份还原（字节不变）。
- 回滚点：写前自动备份 `codelens-run/backups/20261222-1010xx-…__*.bak`；EOL 归一另存 `…-eol*__*.bak`。

## 阶段三 · 测试备注

- 靶区改后用例：cron 7、runner 4、proposals 13、routines 15、routines-routes 11、run-target 7、proposals-routes 5、wiring 5、sources 8、residue 6。
- 运行方式：`node node_modules/vitest/vitest.mjs run <file>`（cwd=server）。
- 行数：全部 ≤300（无新增 ceiling）。
- EOL：edit_file/write_file 整文件转 CRLF（轮 9 已知坑）→ 本轮已全部归一化 LF 并复跑全量。

## 阶段四 · 验收对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 状态 |
|---|---|---|---|---|---|
| R10-C1 | 10 | 修复 | 裸奔 L1 | parseCron 保留 restricted；nextCronTime 读字段；parseCronInternal 复用 | 验收绿 |
| R10-C2 | 10 | 修复 | 空转 Q1 | cron 测例整时刻断言 + AND 反例 + 两入口同口径 | 验收绿 |
| R10-C3 | 10 | 增强 | 裸奔 L2 | notifySettled 只调一次、异常吞掉 | 验收绿 |
| R10-C4 | 10 | 增强 | 裸奔 L3 | approve 异常路径 reopen + 500 | 验收绿 |
| R10-C5 | 10 | 修复 | 裸奔 L4 | enabled=false ⇒ nextRunAt=null 不变量 | 验收绿 |
| R10-C6 | 10 | 增强 | 空转 Q2 | resolveRunTarget 表驱动 7 判据 + 变异探针 | 验收绿 |
| R10-C7 | 10 | 增强 | 空转 Q3 | 预算闸边界 3 判据 + 变异探针 | 验收绿 |

## 守护门禁（实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（server） | 0 输出 | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run`（server 全量） | 433 文件 / 3519 用例全绿（基线 431/3501） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | 83=83，独立读取键=1 OK | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | 1159 文件 / 1159 达标 / 0 越线 | 0 |
| D4 漂移核验 | 逐条对 `.self-upgrade/baseline.json`（624） | 619 一致 / 5 漂移（全是轮 1-8 既有）/ 0 幽灵；本轮 11 改动文件 0 命中 protected | — |

## 剩余风险

1. **D4（人工）**：5 条既有漂移（post-sync-verify.e2e/unit、judge eval-rate/tool-discipline、rsi iteration-gate）未重锚；本轮未新增。
2. **scheduler.service.ts 仍在 protected**：靠修 cron.ts 修好语义；`as CronSchedule` 冗余 cast 未清（不为清 cast 新增漂移）。
3. **resolveRunTarget 占位分支不可达**（registry 静态 9 家）——已注释留白，未伪造覆盖。
4. **scanRunHealth 的 RUN_MAX_ROWS=50 截断**使「近 14 天 N 次 run」口径在 >50 条时失真——未改，建议另立单。
5. **命名拼写**（assesResidue / finichReasonOf / RUN_MIN_FALURE / TRANSINTE_PATTERNS / ResiduePatterun）属导出面，重命名是契约变更——另立单。
6. **cron 语义边界**：仅 5 段；`L/W/#` 不支持（文档已声明）；DST 未专门处理。
7. **日志落盘**：`RSI-REVIEW-LOG-NEW.md` 不在写范围 → 本轮记录在 `docs/review/round10-proactive.md`，需辅助同步回主日志。
