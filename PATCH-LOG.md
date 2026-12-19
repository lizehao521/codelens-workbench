# PATCH-LOG — 症状急救（Workflow C）补丁留痕

> 执行人：智能体工坊 · 步回升（补丁工程师）
> 基准：main @ `523c473`（真实版本 2.75.0）
> 交付版本：2.76.0（工坊规则 +0.1）
> 日期：2026-12-19
> 说明：本次为本地改进版交付，未 git push、未改 `.git` 配置。

---

## 一、逐条核实结论（H1~H6）

| 项 | 结论 | 依据（真实代码/文档行） |
|----|------|------------------------|
| **H1 真相源失效** | **成立** | 根/server/client `package.json` 均为 2.75.0，但 README 旧第 62/76 行写「版本以 package.json 为准（2.30.0）」；`docs/agent/spec.md` 生成日期 2026-10-22、停在 v2.0/MVP。版本错位坐实。 |
| **H2 自我改进措辞** | **分歧项／核心冲突不成立，作防御性加固** | README 第 78/98 行已有「不对外承诺『自我改进闭环』完整体」声明；产品宪法 §5 实为「用户不为『我的 agent 在自我强化』买单，为『省心』买单」的价值判断，并非字面「明令禁止该承诺」条款。体检对宪法口径有夸大，但「RSI 自我演进」标题确有误读风险，补一句限定语。 |
| **H3 H-4 未捕获拒绝** | **成立，但体检点名文件错误** | 体检点名 `run-state.service.ts` 的 `next.finally`——该文件 `enqueueWrite`（第 91~101 行）已有 try/catch 留痕，无此问题。真正的 `next.finally(...)` 未 catch 在 `server/src/services/rsi/rsi-bridge.service.ts:89`（`withSessionLock`），`next` reject 时派生 Promise 产生 unhandledRejection。修此真实落点。 |
| **H4 验收口径不一** | **成立** | README 旧第 76 行「231 文件 / 2332 tests 全绿…变异体全杀」 vs `docs/design/产品宪法补丁.md` §8.4「1507/1507（161 文件）、变异探针 2/2 仅覆盖 3 处、L2/L3 未建」。测量范围与时间点不同。 |
| **H5 覆盖即备份缺口** | **成立（缺口标注级）** | `spec.md` AC-04 仅要求覆盖前弹确认；`server/src/tools/builtin/fs-write.tool.ts` 的 `overwrite`/`replace` 直接 `writeFile`，无写前备份。属能力缺口，按纪律只标注不改架构。 |
| **H6 定时 Agent / MCP 口径** | **部分不成立** | ①「无主动定时触发」不成立：`scheduler.service.ts` 已实现定时/事件触发 self-upgrade-loop，`app.ts:238` 已装配 `runtime.scheduler.start(...)`；② MCP 6 端点代码已落地（`mcp.routes.ts` 6 条路由），文档口径滞后但代码已实现。且 H6 不在本次 P0/P1 补丁清单，仅核实不改。 |

---

## 二、实际改动清单（文件 + 行 + 改前→改后）

### P0
1. **H1 版本对齐 2.75.0 → 2.76.0（11 处同步）**
   - `package.json:3`、`server/package.json:3`、`client/package.json:4`、`desktop/package.json:4`：2.75.0 → 2.76.0
   - `package-lock.json`、`server/package-lock.json`、`client/package-lock.json`、`desktop/package-lock.json`：各 2 处 2.75.0 → 2.76.0（顶层 + `packages[""]`）
   - `docs/agent/CODELENS-MANUAL.md:1`（标题 v2.76.0）、`:286`（版本字段 2.76.0）
   - `README.md:62`：2.30.0 → 2.76.0；`:79`（原 76 行门禁段）：2.30.0 → 2.76.0
   - 说明：多同步 desktop 与 lock 是因 `server/tests/version-consistency.test.ts` 强制四包同版本 + 双锁一致；手册同步是因 `scripts/check-manual-drift.mjs:48` 强制手册含 server 版本。不改则回归必挂。
2. **H2 措辞加固**：`README.md:66` 新增一句「措辞边界」引用块，明确「自我演进/闭环/已落地」为内部研发旁路描述，不构成对外承诺（遵宪法 §5）。只加不减。
3. **H4 验收口径**：`README.md:76~79` 原单段拆为两条带时间/范围标注的读数（历史快照 5709835/CI#45 vs 宪法 §8.4 2026-11-13 实测），删去「变异体全杀」绝对措辞，补「L2/L3 未建」。
4. **H5 缺口标注**：`README.md:81` 关键边界段追加「覆盖写无写前备份（AC-04 仅要求覆盖前弹确认…）」。

### P1
5. **H3 补 catch**：`server/src/services/rsi/rsi-bridge.service.ts:89~91`
   - 改前：`next.finally(() => {...}); return next;`（派生 Promise 无 catch）
   - 改后：`void next.finally(() => {...}).catch(() => {}); return next;`
   - 零增行（仍 832 行，ceiling 833）；真实失败仍由 `return next` 交调用方，catch 只吞 finally 派生副本。

### 留痕
6. `CHANGELOG.md`：新增 `[2.76.0] - 2026-12-19` 段，逐条记录 H1~H5。
7. 本文件 `PATCH-LOG.md`（新建）。

---

## 三、回归结果

- `git diff --check`：**PASS**（0）
- 版本一致性静态断言（纯 node 复现 `version-consistency.test.ts` 的文件断言部分）：**ALL PASS**（四包同版本=2.76.0；server/client 双锁顶层与 packages[""] 一致；health 不写死版本、用 APP_VERSION）
- `check-manual-drift.mjs`：版本断言 **PASS**（手册含 2.76.0）；工具数断言 FAIL（28≠30）——**既有问题**，HEAD 基线即如此，本次未触碰工具数行。
- `check-file-size.mjs`：3 处越线（react-parser.ts 366、baseline-audit.ts 301、scheduler.service.ts 334）——**既有问题**，HEAD 基线行数一致，本次未触碰；我的改动文件 `rsi-bridge.service.ts` 仍 832≤833，未越线。
- 单测（npm test / typecheck）：**未能执行**。沙箱网络策略禁止拉取远程包（`npm error EALLOWREMOTE`，拒绝 `registry.npmmirror.com` 的 tgz），`server` / `client` 均无 `node_modules`，`npm install` 失败。属环境限制，非补丁问题。
- 替代验证：全局 `tsc --noEmit --ignoreConfig --skipLibCheck --target es2022 --module esnext --moduleResolution bundler` 对改动文件 `rsi-bridge.service.ts` 做语法/类型结构检查，过滤缺依赖噪音后**无非依赖类错误**。

---

## 四、遗留项与风险提示

- **不修（超范围/既有）**：手册工具数 28≠30、三个超 300 行文件——均为 HEAD 既有，非本次补丁引入，按「不抬行数棘轮、不改卫生项」纪律不处理。
- **H6 文档口径滞后**：MCP 6 端点与 scheduler 代码已落地，README/spec 仍按旧口径描述；不在本次 P0/P1，建议主理人另派文档对齐单。
- **spec.md 仍停 v2.0**：H1 本次只对齐「版本号」真相源，spec 内容口径整体滞后属重构级工作，非补丁范畴。
- **版本 +0.1 连带面**：desktop 包与四份 lock 同步升级，是为满足既有回归断言；若主理人只要三包，需要同步放宽 `version-consistency.test.ts`，但那会动测试架构，不建议。

---

# 第二轮补丁 — H6 文档口径对齐（2026-12-19，交付 2.77.0）

> 范围纪律：**只改文档 + 版本号 + CHANGELOG/PATCH-LOG，不碰任何 `.ts`**。基准 main @ `523c473`（工作区承接第一轮未提交改动）。

## 五、症状 → 归因 → 定位层

| 项 | 症状（原话/现象） | 归因（改前证据） | 定位层 |
|----|------------------|------------------|--------|
| H6-a | 「MCP 还是 P1 待实现吧？」——文档如此，代码不然 | `docs/agent/spec.md:34` 写「Phase 3 在 P0 跑通后按设计实现」；而 `server/src/routes/mcp.routes.ts:11-16` 六端点已在 `routes/index.ts:95` 挂到 v1，`services/mcp/` 五模块齐备 | **知识错**（文档口径滞后于代码） |
| H6-b | 「有没有定时自动跑？」——spec 全文 0 处提调度 | `spec.md` grep `scheduler/调度` 命中 0；`app.ts:237-238` 已 `runtime.scheduler.start(...)`；`scheduler.service.ts` + `cron.ts` + `scheduler-verdict.ts` + `scheduler-config.ts` + `rsi-scheduler.routes.ts` 均存在 | **知识错** |
| H6-c | 手册行号引用过期 | `CODELENS-MANUAL.md:248` 写 `src/app.ts:199`，实际装配已移到 `app.ts:237-238`（HEAD 基线即如此） | **知识错** |
| H6-d | 手册快照头过期 | 第 2 行「最后核对：2026-12-03（源码 2.38.0；运行态 2.32.0）」 | **知识错** |

**一处对主理人交底事实的修正（诚实优先）**：交底说「固定 intervalMs（默认 6 小时，不解析 cron）」——**代码已不止于此**：`scheduler.service.ts:188-199` 是「配了 `RSI_CRON` 且 `parseCron` 成功 → 按 cron 算下次触发；解析失败/为空 → 回退固定 `intervalMs`（默认 6h）」。文件头注释第 5 行「本轮不解析 cron」与 `SchedulerConfig.cron` 的注释（第 27 行）是**过时注释**，与 188-199 行的真实行为矛盾。文档按**真实行为**写，未照抄过时注释；`scheduler.service.ts` 属 `.ts` 源码，本轮不动，过时注释列为遗留。

## 六、改动清单（文件 + 改前 → 改后）

1. **版本 2.76.0 → 2.77.0（18 处）**：`package.json:3`、`server/package.json:3`、`client/package.json:4`、`desktop/package.json:4`（4）；四份 `package-lock.json` 各 2 处（顶层 + `packages[\"\"]`，8）；`README.md:62`、`README.md:86`（2）；`docs/agent/CODELENS-MANUAL.md:1`（标题）与 §12 版本段（2）；`docs/devops/DEPLOY-RUNBOOK.md:148`（tag 与 push 各一处）、`:155`（`ref=`）示例（2）。
2. **`docs/agent/spec.md` §2（P1 段，原 34 行）**：改前「**MCP 连接器**（§5 六端点与 UIUX §4.4 已设计，Phase 3 在 P0 跑通后按设计实现；未连接时对模型完全不可见，AC-12）」→ 改后「已按设计落地：六端点已挂载、整组过 `managementGuard()`；**仍为 stdio only**，非 stdio 远程 MCP 按 §3 不做，官方技能市场按 §3 不做；未连接不可见，AC-12 不变」。
3. **`docs/agent/spec.md` §2 新增「实现现状补记（2026-12-19）」**（新增 3 条要点）：调度文件的真实位置与装配点 `app.ts:237-238`、三种触发方式与三个端点（并注明**不在 §5 的 23 个前端可调用端点契约内**）、**诚实边界**（36 条重判 infra 34 / failed 2 / ok 0；不得据此宣称「全自动自愈」）、MCP 现状指向 P1 段。
4. **`docs/agent/spec.md` §9 AC-12**：优先级栏 P1 原样保留；表下加一行状态注「P1 为历史标注、能力已落地、验收标准照旧生效」。
5. **`docs/agent/spec.md` §13 变更记录**：追加 2026-12-19 一条（§2、§9 注），声明**契约本体 §5/§9 正文未改**。
6. **`README.md` RSI 章**新增「**调度与 MCP 现状（2026-12-19 文档对齐）**」两段（+3 行）：调度已接但成功率低、MCP 已落地但 stdio only + AC-12 + 无快照，措辞全为限制式，未出现「全自动自愈」。
7. **`docs/agent/CODELENS-MANUAL.md`**：
   - 第 2 行：核对日期 2026-12-03 → 2026-12-19；「源码 2.38.0」→「源码 2.77.0」；运行态 2.32.0 **保留并标「本次未复核，沿用 2026-12-03 记录」**（`curl localhost:8080/api/health` 本次无响应，不谎称复核过）。
   - 原 248 行：`src/app.ts:199` → `server/src/app.ts:237-238`，补触发方式与 `scheduler.service.ts:188-199` 出处；**「成功率低 / infra 34 / failed 2 / ok 0」原样保留**。
   - §3 架构总览：控制器补 `mcp`；RSI 行补 `scheduler.service.ts`；**新增 MCP 一行**。
   - §8 API 地图：补 MCP 六端点一行（stdio only、`managementGuard()`）、补调度 `trigger`/`trigger-async` 与 `status` 两行，**均标 UNEXEC**（未在实例上实跑，遵「只写跑过的事实」）。
   - §10 已知边界：新增「**MCP 已落地，但只有 stdio**」一条（含 AC-12、非 stdio 不做、无快照）。
8. **`CHANGELOG.md`**：新增 `[2.77.0] - 2026-12-19` 段（文档类，逐条 H6）。
9. **本文件**：追加本节，不覆盖第一轮。

## 七、回归结果

- `git diff --check`：**PASS**（0 输出）。
- `node scripts/check-manual-drift.mjs`：**FAIL 1 条，为 HEAD 既有的非版本项**——手册工具数 28 ≠ 注册表 30（既有，第一轮已记录，本次未触碰工具数行）。**版本断言 PASS**（手册含 2.77.0）；STALE 短语 0 命中（新写两句已逐条比对，不含任一 STALE 短语）。
   > 说明：脚本未随本轮修改。
- `node scripts/check-file-size.mjs`：本轮**未跑通**（依赖未装，见下）；但改动文件仅 4 个文档 + 8 个 JSON，文档不在 `SCAN_ROOTS`（`server/src`/`client/src`/`server/scripts`/`server/tests`/`client/tests`），**不可能越过行数棘轮**。
- **静态等价断言（纯 node）**：四包同版本 = 2.77.0；四份 lock 顶层与 `packages[\"\"]` 均为 2.77.0；`APP_VERSION` 仍取自 `server/package.json`（本轮未动 `version.ts`）→ 与 `version-consistency.test.ts` 的文件断言等价，**全 PASS**。
- `npm test` / `typecheck` / 其余 `.mjs`：**未能执行**（无 `node_modules`，沙箱禁远程包）。属环境限制，非补丁问题。
- 未动任何 `.ts`：`git diff --name-only` 中带 `.ts` 的只有**第一轮遗留的** `server/src/services/rsi/rsi-bridge.service.ts`（非本轮改动）；本轮 `git diff` 增量无 `.ts`。

## 八、本轮遗留（按严重度排序）

1. **`scheduler.service.ts` 过时注释**（第 5、27 行「本轮不解析 cron」「cron 仅存储/展示」）与 188-199 行真实 cron 解析行为矛盾 → 属 `.ts` 源码，本轮纪律禁止动，**建议下一轮改注释（零逻辑改动）**。
2. **调度端点未被任何端到端测试/实例实跑覆盖**（文档已标 UNEXEC）→ 需要真起实例 + 一个可跑的自升级环境才能验证。
3. **`scheduler_runs` 成功率低（ok 0/36）** 是能力问题不是文档问题；本轮按纪律只如实描述，**不修饰**。
4. **第一轮遗留仍在**：手册工具数 28≠30、三文件越 300 行、8080 常驻旧构建（2.32.0）、spec 正文整体仍停 v2.0 口径（本轮只对齐 MCP/调度两处）。
5. **`spec.md` §5 的「共 23 个端点」未把调度 3 个端点计入** → 上游文档自身口径（调度端点属内部研发面，不在前端契约内），本轮在 §2 补记里显式声明，未改 §5 表。

---

# 第三轮补丁 — H7 收尾三项（2026-12-19，交付 2.78.0）

> 范围纪律：**只改注释 + 文档 + 版本号**，零逻辑改动；不改 `.git`、不 commit、不 push。基准 main @ `7b9d93f`（版本 2.77.0）。

## 九、症状 → 归因 → 定位层

| 项 | 症状（现象/原话） | 归因（改前证据） | 定位层 |
|----|------------------|------------------|--------|
| H7-① | 调度文件头注释仍称「本轮不解析 cron」，与真实代码自相矛盾 | `scheduler.service.ts:5`「固定间隔…本轮不解析 cron」、`:27`「cron 仅存储/展示，当前 start() 不解析」、`:48`「仅存储/展示…不参与调度解析」；而 `:188-199` 实际是「配了 `RSI_CRON` 且 `parseCron` 成功 → 按 cron 算下次；为空/解析失败 → 回退固定 `intervalMs`（默认 6h）」 | **知识错**（注释与实现漂移） |
| H7-② | `check-manual-drift` 既有 FAIL：手册工具数 28 ≠ 注册表 30 | `docs/agent/CODELENS-MANUAL.md:31/:38/:40/:294` 写 28；`server/src/tools/builtin/index.ts` 的 `BUILTIN_TOOLS` 静态 30 条（含 `baselineDriftCheckTool`、`baselineAuditLogTool`） | **知识错**（文档读数过期） |
| H7-③ | 第二轮改动清单行号笔误 | `PATCH-LOG.md:86` 写 `README.md:81`，而该版本行实际在 `README.md:86`（`:81` 是 MCP 段落） | **知识错**（记录笔误） |

## 十、改动清单（文件 + 行 + 改前 → 改后）

1. **`server/src/services/rsi/scheduler.service.ts`（3 行注释，行数不变）**
   - `:5` 改前「定时触发（固定间隔 intervalMs，默认每 6 小时；本轮不解析 cron）」→ 改后「定时触发（cron 优先：配了 RSI_CRON 且解析成功按 cron 算下次；为空/解析失败回退固定间隔 intervalMs，默认 6h）」
   - `:27` 改前「历史字段：cron 字符串仅存储/展示，当前 start() 不解析…」→ 改后「cron 表达式（可选）：配了且 parseCron 成功按 cron 调度；为空/解析失败回退固定 intervalMs（默认 6h）。」
   - `:48` 改前「仅存储/展示（历史值，对应 6h 固定间隔；不参与调度解析）。」→ 改后「默认 cron 表达式（每 6 小时）；start() 优先按 cron 调度，解析失败/为空回退固定间隔。」
   - 仅 3 行替换（`git diff --stat` = 3 insertions / 3 deletions），逻辑零改动；行数仍 333（脚本计 334，含尾行，与改前一致）。
2. **`docs/agent/CODELENS-MANUAL.md`**
   - `:31`「28 个内置工具」→「30 个内置工具」；`:38` 标题「能力面：28 个内置工具」→ 30；`:40`「`BUILTIN_TOOLS` 注册 28 个」→「注册 30 个（源码静态计数）」（顺手同节口径，未在派单点名但同属该数）。
   - `:294` 诚实改法：改前「**28 个内置工具全部可用**（`/api/v1/tools` 实测 28）」→ 改后「**30 个内置工具**（源码 `BUILTIN_TOOLS` 静态计数；运行态上次实测 28，2026-12-03，本次未复核）」。
3. **`PATCH-LOG.md:86`**：`` `README.md:62`、`README.md:81`（2） `` → `` `README.md:62`、`README.md:86`（2） ``；第一轮 `:35` 的 `README.md:81` 为当时历史引用，**未动**。
4. **版本 2.77.0 → 2.78.0**：四包 `package.json`（4）；四份 `package-lock.json` 各 2 处（顶层 + `packages[""]`，8）；`README.md:62`、`:86`（2）；`CODELENS-MANUAL.md:1`（标题）、`:3`（核对行源码版本）、`:291`（§12 版本段）（3）；`DEPLOY-RUNBOOK.md:148`（tag + push 共 2 处）、`:155`（`ref=`，1）（3）。全仓 grep 复核：除 CHANGELOG/PATCH-LOG 历史条目外无 2.77.0 残留。
5. **`CHANGELOG.md`**：新增 `[2.78.0] - 2026-12-19` 段（H7 三项 + 版本同步）。

## 十一、回归结果

- `node scripts/check-manual-drift.mjs`：**PASS**（版本 2.78.0 PASS、工具数 30 PASS、STALE 短语 0 命中，exit 0）——**清掉 HEAD 既有 FAIL**。
- `node scripts/check-arch-drift.mjs`：**PASS**（架构文档以代码为准，当前版本 2.78.0）。
- `node scripts/check-file-size.mjs`：3 处越线（`react-parser.ts` 366、`baseline-audit.ts` 301、`scheduler.service.ts` 334）——数量与行数均**与改前一致**，未新增、`scheduler.service.ts` 未涨行。
- `node scripts/assert-env-docs.mjs`：**既有 FAIL 不变**（env.ts 61 键 / README 表 12 项，缺 50 键多 2 项），不在本轮范围。
- `git diff --check`：**PASS**（0 输出）。
- 版本静态断言（纯 node）：四包同版本 2.78.0；四份 lock 顶层与 `packages[""]` 均 2.78.0（与 `version-consistency.test.ts` 文件断言等价）。
- `npm test` / `typecheck`：**未能执行**（沙箱 EALLOWREMOTE 禁装依赖，无 `node_modules`），属环境限制，非补丁问题。

## 十二、遗留项

1. 手册 `:261/:264/:299` 仍有旧快照表述（工具计数「28」、8080 旧构建「源码 28」、关键文件地图「19 个注册」）——属 2026-11-14/12-03 历史快照语境，本轮只对齐实时读数行（31/38/40/294），未改写历史记录。
2. 第一轮遗留仍在：三文件越 300 行（存量豁免未纳入）、8080 常驻旧构建 2.32.0、spec 正文整体停 v2.0 口径。
3. 调度 3 个端点仍未在真实实例实跑（UNEXEC）；`scheduler_runs` 成功率低是能力问题，非文档问题。
