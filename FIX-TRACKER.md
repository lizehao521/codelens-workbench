# FIX-TRACKER — 双向审查修复工程实时台账

> Feature：`bidir_review_fix`（`.codeartsdoer/specs/bidir_review_fix/`）
> 修复对象：`docs/CODELENS-FIX-DOC.md`（归档副本；原 `C:\Users\Administrator\Desktop\CODELENS-FIX-DOC.md`）
> 契约：`spec.md`（验收判据唯一来源）＋ `design.md`（D1~D7）＋ `tasks.md`（43 子任务）
> 红线：不改 D4 域（例外见 §5）、不抬行数棘轮、不伪造证据（UNEXEC）、每处修复附 `FIX(编号)` 逻辑注释、先记录后修复

---

## 一、工程信息

| 项 | 值 |
|---|---|
| 工程启动 | 2026-12-15 |
| 当前阶段 | 阶段 5（终局验证完成） |
| 基线快照 | `tmp/fix-baseline-manifest.txt`（606 文件，SHA-256，4 域） |
| diff 事实源 | **git 不可用**（PATH + 3 处常见安装路径均无），已降级为文件哈希快照（design D2） |
| 精度声明 | 快照为文件级 diff；行级改动以修改前后文件内容人工对比，精度损失在 REVIEW-REPORT 显式声明 |
| D2 首次改动授权 | 用户口径"进入下一阶段/继续推进"= 批准任务清单执行（2026-12-15） |
| D4 例外授权 | **attribution=human**：M-3 两文件 + baseline 重锚（用户批准任务 3.14 范围） |

### 状态枚举（承 spec 6.2 九态）

`待核实` / `核实中` / `待修复` / `修复中` / `待验证` / `已闭环` / `BLOCKED-D4` / `UNEXEC-ENV` / `确认延期`

---

## 二、批次总览

| 批次 | 编号范围 | 项数 | 性质 | 状态 | 备注 |
|---|---|---|---|---|---|
| P0 | H-1~H-4、W-1、W-2 | 6 | 预置复核 | **已闭环** | H-2/W-2 修补完成 |
| P1 | M-1/M-4/M-5/M-6/M-10/M-11/M-17/M-18/M-19/M-20/M-21、E-1/E-2/E-3 | 14 | 预置复核 | **已闭环** | M-11/M-19/E-3 修补完成 |
| P2-已修 | M-7/M-13/M-14/M-15/M-16/W-3/W-4/W-6/W-7 | 9 | 预置复核 | **已闭环** | 全部满足 |
| P2-未修 | M-2/M-3/M-8/M-9/M-12/W-5/E-4/E-5/E-6/E-7/E-8 | 11 | **新编码** | **已闭环** | W-8a 亦已落地 |
| W-8 | W-8a（evo 9 处）/ W-8b（server 11 处） | 2 组 | 可观测性 | **W-8a 已闭环 / W-8b 保留低** | 见 §3.6 |
| P3 | L-1~L-24 | 24 | 覆盖+延期 | 确认延期 | 默认路径 |
| 元任务 | 6 处文档矛盾 / W-8 定级 / M-12 路径 / NEW 附录 | - | 澄清/归档 | 已澄清待确认 | W-8 待拍板 |

> 活跃批次唯一：前置批次闭环方可开下一批（spec 5.2.1-1）。

---

## 三、逐项条目（66 项）

### 3.1 P0（6 项）

| 编号 | 状态 | 变更依据 | 修复说明 | 验证证据 | 授权记录 |
|---|---|---|---|---|---|
| H-1 | 已闭环 | 核实确认 + 预置复核满足 | `FIX: H-1` @ agent-loop.service.ts:487-503 | 批次闸门 F-1 | — |
| H-2 | 已闭环 | 核实需修正 + 部分满足 → 修补 | `FIX(H-2)` @ run-state.service.ts read() console.warn（同步直调维持） | F-1 全绿 | — |
| H-3 | 已闭环 | 核实确认 + 满足 | `FIX: H-3` @ runStore/serverSessionStore/agent-stream-handlers | F-1/F-2 | — |
| H-4 | 已闭环 | 核实确认 + 满足 | `FIX: H-4` @ rsi-bridge.service.ts:72-122 | F-1 | — |
| W-1 | 已闭环 | 核实确认 + 满足 | `FIX: [W-1]` @ evo app.ts:16-28,111 | F-3 | — |
| W-2 | 已闭环 | 核实部分满足 → 修补 | `FIX(W-2)` @ ops-core.ts:126-135（分隔符边界） | F-3 + W-5 脚本 | — |

### 3.2 P1（14 项）

| 编号 | 状态 | 变更依据 | 修复说明 | 验证证据 | 授权记录 |
|---|---|---|---|---|---|
| M-1 | 已闭环 | 核实确认 + 满足 | `FIX: M-1` @ agent-loop.service.ts:935-939 | F-1 | — |
| M-4 | 已闭环 | 核实确认 + 满足 | `FIX: M-4` @ context-manager.service.ts:51-63 | F-1 | — |
| M-5 | 已闭环 | 核实确认 + 满足 | `FIX: M-5` @ ledger-verify.ts:358-369 | F-1 | — |
| M-6 | 已闭环 | 核实确认 + 满足 | `FIX: M-6` @ agent-loop.service.ts:704-712 | F-1 | — |
| M-10 | 已闭环 | 核实确认 + 满足 | `FIX: M-10` @ judge.service.ts:244-271 | F-1 | — |
| M-11 | 已闭环 | 核实部分满足 → 修补 | `FIX(M-11)` @ adversary.service.ts（降级标记 + 留痕 + 入口重置） | F-1 | — |
| M-17 | 已闭环 | 核实确认 + 满足 | `FIX: M-17` @ AuditView.tsx:106-127 | F-2 | — |
| M-18 | 已闭环 | 核实确认 + 满足 | `FIX: M-18` @ useChartData.ts:62-69,109-112 | F-2 | — |
| M-19 | 已闭环 | 核实部分满足 → 修补 | `FIX(M-19)` @ api-rsi.ts planRsiDomain 形状校验（压行至棘轮内） | F-2 + typecheck | — |
| M-20 | 已闭环 | 核实确认 + 满足 | `FIX: M-20` @ api-rsi.ts:398-407 | F-2 | — |
| M-21 | 已闭环 | 核实确认 + 满足 | `FIX: M-21` @ stream.ts:139-166,193 | F-2 | — |
| E-1 | 已闭环 | 核实确认 + 满足 | `FIX: [E-1]` @ evolution-engine.ts:295-315 | F-4 | — |
| E-2 | 已闭环 | 核实确认 + 满足 | `FIX: [E-2]` @ codelens-client.ts:337-352 | F-4 | — |
| E-3 | 已闭环 | 核实部分满足 → 修补 | `FIX(E-3)` @ evolution-engine.ts `--known-bugs` 注入 | F-4 | — |

### 3.3 P2-已修（9 项）

| 编号 | 状态 | 变更依据 | 修复说明 | 验证证据 | 授权记录 |
|---|---|---|---|---|---|
| M-7 | 已闭环 | 核实满足 | `FIX: M-7` @ agent-loop.service.ts:718 | F-1 | — |
| M-13 | 已闭环 | 核实满足 | `FIX: M-13` @ runStore.ts:129,150 | F-2 | — |
| M-14 | 已闭环 | 核实满足 | `FIX: M-14` @ serverSessionStore.ts:119,149,154 | F-2 | — |
| M-15 | 已闭环 | 核实满足 | `FIX: M-15` @ serverSessionStore.ts:192,204 | F-2 | — |
| M-16 | 已闭环 | 核实满足 | `FIX: M-16` @ toolCallStore.ts:285 | F-2 | — |
| W-3 | 已闭环 | 核实满足（语义等价） | `[W-3]` @ ops-router.ts:85-99 | F-3 | — |
| W-4 | 已闭环 | 核实满足 | `[W-4]` @ app.ts:99-109 | F-3 | — |
| W-6 | 已闭环 | 核实满足 | `[W-6]` @ api.ts:8-9,20-21 | F-3 | — |
| W-7 | 已闭环 | 核实满足 | `[W-7]` @ RoundDetail.tsx:58 | F-3 | — |

### 3.4 P2-未修（11 项新编码 + E-9）

| 编号 | 状态 | 变更依据 | 修复说明 | 验证证据 | 授权记录 |
|---|---|---|---|---|---|
| M-2 | 已闭环 | 核实确认 → 编码 | `FIX(M-2)` @ executor.service.ts:444（DB/outcome errorKind 统一） | F-1；影响面 grep 已记录 | — |
| M-3 | 已闭环 | 核实确认 → 编码 | `FIX(M-3)` @ cross-generation-verdict.ts:97-102（非法转移返 refused） | F-1 + RSI 246/246 | **attribution=human（D4）** |
| M-8 | 已闭环 | 核实需修正 → 编码（修正版） | `FIX(M-8)` @ openai-compatible.adapter.ts:624-630（非流式摘监听/流式保留） | F-5 脚本 PASS | — |
| M-9 | 已闭环 | 核实确认 → 编码 | `FIX(M-9)` @ context-manager.service.ts + session-mutex.ts（per-session 互斥） | F-1 + context-manager 9/9 | — |
| M-12 | 已闭环 | 核实确认 → 编码（路径修正） | `FIX(M-12)` @ code-review/report.repository.ts + post-sync-verify/report.repository.ts（parseJsonOr） | F-1 typecheck | — |
| W-5 | 已闭环 | 核实确认 → 编码 | `FIX(W-5)` @ ops-core.ts:26-48（规则顺序 + 独立误报） | F-5 W-5 脚本 ALL_PASS | — |
| E-4 | 已闭环 | 核实确认 → 编码 | `FIX(E-4)` @ scorer.ts + evolution-engine.ts + proposal-generator.ts（40/30/20/10） | F-4；grep 无旧值 | — |
| E-5 | 已闭环 | 核实确认 → 编码 | `FIX(E-5)` @ scorer.ts runFullScoringPipeline（targetPath 登记） | F-4 typecheck | — |
| E-6 | 已闭环 | 核实确认 → 编码 | `FIX(E-6)` @ proposal-generator.ts:723（使用 strategies） | F-4 typecheck | — |
| E-7 | 已闭环 | 核实确认 → 编码 | `FIX(E-7)` @ proposal-generator.ts linesToHunk/buildUnifiedDiff（hunk header） | F-4 typecheck | — |
| E-8 | 已闭环 | 核实确认 → 编码 | `FIX(E-8)` @ types.ts + evolution-engine.ts（类型导出） | F-4 typecheck | — |
| E-9 | 已闭环（不修复） | 核实：实际文件在根 `scripts/generate-token-docs.ts`（D4 冻结）；根 package 无 `"type"`（CJS），`__dirname` 可用，**原判不成立** | 无需修改；勘误已写入 docs/CODELENS-FIX-DOC.md §8.2 | — | D4 未触碰 |

### 3.5 P3（24 项）

| 编号 | 状态 | 变更依据 | 修复说明 | 验证证据 | 授权记录 |
|---|---|---|---|---|---|
| L-1~L-24 | 确认延期 | 阶段 2 核实 24/24 存在；默认路径 | 见 VERIFICATION-REPORT §2.5 | — | 用户默认确认 |

### 3.6 元任务与专项

| 编号 | 状态 | 变更依据 | 修复说明 | 验证证据 | 授权记录 |
|---|---|---|---|---|---|
| W-8a | **已闭环** | 定级"中"（evo-workbench 客户端 9 处） | `FIX(W-8a)` @ 7 个组件（console.warn 留痕） | F-9 evo-client build exit 0 / 零残留 | 用户授权"你来决定完善" |
| W-8b | **保留（低）** | server 11 处均为资源清理/旁路 best-effort | 不补日志（避免噪音），记录理由 | — | 同上 |
| DOC-1 | 已定稿 | §七三重不一致 | 归档勘误 §8.1 已写入 | docs/CODELENS-FIX-DOC.md §8.1 | 用户授权"你来决定完善" |
| DOC-2 | 已定稿 | M-22 悬空引用 | 归档勘误 §8.1（删除引用） | 同上 | 同上 |
| DOC-3 | 已定稿 | L-9 属前端 | 归档勘误 §8.1 | 同上 | 同上 |
| DOC-4 | 已定稿 | L-10 属前端 | 归档勘误 §8.1 | 同上 | 同上 |
| DOC-5 | 已定稿 | W-8 未入批次 | 归档勘误 §8.1 + §8.3 | 同上 | 同上 |
| DOC-6 | 已定稿 | 编号复用 | 归档勘误 §8.1 | 同上 | 同上 |
| PATH-1 | 已定稿 | M-12 路径 | 归档勘误 §8.2 | 同上 | 同上 |

---

## 四、验证证据小节（append-only）

> 字段（spec 6.3）：命令｜结果状态｜结果摘要｜时间戳｜基线对比｜关联批次编号

### 4.1 基线（阶段 1，2026-12-15）

| # | 命令（工作目录） | 结果状态 | 结果摘要 | 时间戳 | 关联批次 |
|---|---|---|---|---|---|
| B-1 | `npm run test:acceptance`（server/） | PARTIAL | typecheck exit 0；unit **271 文件 / 2173 passed**；integration **98 文件 / 942 passed / 3 skipped**；task-metadata PASS；tool-contract PASS（28 工具）；file-size PASS（1012 文件）；runtime-view skipped；terminal-returns OK | 15:08~15:16 | 基线 |
| B-2 | `npm run check:suite-floor`（server/） | **UNEXEC-ENV** | krsi 二进制缺失（go 不可用、无预编译产物） | 15:16 | 基线 |
| B-3 | `npm test`（client/） | 通过 | **63 文件 / 321 passed** | 15:08 | 基线 |
| B-4 | `npm test`（minis/） | **UNEXEC-无测试面** | `No test files found` | 15:18 | 基线 |
| B-5 | `npm run typecheck`（minis/） | 通过 | exit 0 | 15:18 | 基线 |
| B-6 | `npm run typecheck`+`build`（evo-server/） | 通过 | 均 exit 0 | 15:14 | 基线 |
| B-7 | `npm run build`（evo-client/） | 通过 | exit 0 | 15:14 | 基线 |
| B-8 | `bash scripts/e2e.sh` | 未跑 | bash 不可用（后续终局标 UNEXEC-ENV） | — | 基线 |

### 4.2 阶段 2 核实

| # | 检查 | 结果状态 | 结果摘要 | 时间戳 | 关联批次 |
|---|---|---|---|---|---|
| V-1 | VERIFICATION-REPORT 完整性扫描 | 通过 | 66 项编号全覆盖（ALL_66_PRESENT） | 17:05 | 阶段 2 |
| V-2 | 快照对比 | 通过（非源码差异已声明） | 源文件零变更；仅 tsbuildinfo + package-lock | 17:05 | 阶段 2 |

### 4.3 阶段 3/5 修复验证（终局）

| # | 命令（工作目录） | 结果状态 | 结果摘要 | 时间戳 | 关联批次 |
|---|---|---|---|---|---|
| F-1 | `npm run test:acceptance`（server/，重跑） | PARTIAL（suite-floor UNEXEC-ENV） | typecheck exit 0；unit **271 / 2173 passed**；integration **98 / 942 passed / 3 skipped**；task-metadata PASS；tool-contract PASS（28）；file-size **PASS 1013/1013**；runtime-view skipped；terminal-returns OK | 16:52~16:59 | P0/P1/P2 |
| F-2 | `npm test`（client/） | 通过 | **63 文件 / 321 passed**（与基线一致） | 16:52 | P0/P1/P2 |
| F-3 | `npm run typecheck`+`build`（evo-server/）+ `npm run build`（evo-client/） | 通过 | 均 exit 0 | 16:39 | W |
| F-4 | `npm run typecheck`（minis/） | 通过 | exit 0；`npm test` 仍 UNEXEC-无测试面 | 16:39 | E |
| F-5 | W-5 脚本（10 用例）/ M-8 监听器脚本 | 通过 | **ALL_PASS**；`M8_NONSTREAM_LISTENERS before=0 after5=0` | 16:38/16:47 | W-5/M-8 |
| F-6 | RSI 全量 `npx vitest run src/services/rsi/` | 通过 | **22 文件 / 246 passed**（M-3 判据同步后） | 16:39 | M-3 |
| F-7 | `context-manager.service.test.ts` | 通过 | **9/9**（M-9 重构后） | 16:49 | M-9 |
| F-8 | `bash scripts/e2e.sh` | **UNEXEC-ENV** | bash 不可用（PATH 无 bash） | — | P0 |
| F-9 | `npm run build`（evo-client/，W-8a 后） | 通过 | exit 0（37 modules，2.63s）；`.catch(() => {})` 零残留，`FIX(W-8a)` 7 处 | 17:20 | W-8a |

**环境异常记录**：
- minis 依赖缺失 → `npm ci` 失败（lock 与 package.json 不同步）→ `npm install --legacy-peer-deps` 成功 → 补 `vite@^6.4.0 --no-save` 成功；`package-lock.json` 被重写（非源码）。
- krsi 二进制缺失（`server/krsi` 仅 Go 源码、go 不可用）→ suite-floor UNEXEC-ENV。
- bash 不可用 → e2e UNEXEC-ENV。
- git 不可用 → diff 退化快照。

### 4.4 D4 例外记录

| 项 | 内容 |
|---|---|
| 授权 | **attribution=human**（用户批准任务 3.14 范围；2026-12-15） |
| 改动文件 | `server/src/services/rsi/cross-generation-verdict.ts`（M-3 实现）<br>`server/src/services/rsi/cross-generation-verdict.evidence.test.ts`（M-3 判据同步） |
| 基线重锚 | `node server/scripts/check-self-upgrade.mjs --baseline` → **608 受保护文件**（原 597；新增 11 个存量测试文件一并纳入） |
| 重锚时间 | 2026-12-15T08:44:22.212Z |
| 旧基线副本 | `tmp/baseline-before-reanchor.json`（工作副本，不入库） |
| 存量漂移说明 | 围栏检查发现的其它受保护文件改动（tests/run-resume.test.ts、judge.service.ts、ledger-verify.ts、rsi-bridge.service.ts 等）均为**预置修复遗留**（早于本工程），非本轮改动 |

---

## 五、遗留项小节

| 类型 | 编号 | 原因 | 归属 |
|---|---|---|---|
| UNEXEC-ENV | suite-floor / krsi | go 不可用、无预编译 krsi.exe | 环境；恢复 go 后可重跑 |
| UNEXEC-ENV | e2e | bash 不可用 | 环境；Git Bash 可用后重跑 |
| 无测试面 | minis test | 项目无测试文件 | 结构性；typecheck 为最低验证面 |
| 结案-不修 | E-9 | 原判不成立（CJS 下 __dirname 可用）+ D4 未触碰 | 已完成勘误 |
| 结案 | W-8a | 已补 console.warn（9 处 / 7 文件） | 已完成 |
| 保留低 | W-8b | server 11 处 best-effort 吞错，补日志只增噪音 | 已记录理由 |
| 已定稿 | DOC-1~6 / PATH-1 | 归档勘误 `docs/CODELENS-FIX-DOC.md` §8 | 已完成 |
| 非源码差异 | tsbuildinfo / package-lock | 构建产物 + 环境恢复重写 | 已声明 |

---

*台账建立于阶段 1 任务 1.6；阶段 2 核实、阶段 3 修复、阶段 5 终局验证完成后更新（2026-12-15）。*
