# 轮 15 · 悬置项择优适配（治理层 P-03..P-07 + 记忆锚点查询面 P-13/P-14 + 制品边界 P-08/P-12）

> 指令：「共五轮，待人工决策，交给 codelens 进行择优适配」——本轮对轮 10-14 收口登记的「待人工决策 / 另立单 / 需人裁决」悬置项（P-01..P-22）作最佳技术判断并实现。
> 靶区（自主确定）：`server/src/services/governance/*`（budget-authority / resource-memory / permission-contract / orchestration / decision-audit）、`server/src/controllers/anchor.controller.ts`（+anchor.repository 枚举导出）、`server/src/services/artifacts/artifact.service.ts`（P-08），以及对应判据。
> 模式：混合（诊断 → 修复 / 增强 / 精炼）。未新增外部能力；未启用任何默认休眠的治理闸（P-21 维持休眠）；未改任何 protected 文件（12 个改动文件 0 命中 .self-upgrade/baseline.json protected）。

## 阶段一 · 双清单（方向一 × 方向二 互审）

### 方向一（外循环：以代码逻辑审代码质量 · 抓空转/假绿）

| 编号 | 严重度 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R15-Q1 | 高 | tests/governance-budget.test.ts:117-123（`clearWindow 复位；trip 手动跳闸`） | trip 用例只断言 `circuitState==='open'`，从未在 trip 后 probe —— 冷却窗语义完全没被钉住 | 「手动跳闸立刻被 probe 闭合」这一真实缺陷对全部判据不可见（假绿） | C1 补 trip→probe 冷却窗用例并修 trip |
| R15-Q2 | 中 | tests/governance-orchestration.test.ts:120-127（retrieveWithBudget 用例） | 用例里的超预算条恰好位于列表末尾，break 与 continue 不可区分 | 同层「长条目饿死后续短条目」长期可逃 | C2 用「超长首条 + 短命中条」钉红 |
| R15-Q3 | 中 | tests/governance-contract.test.ts:117-127 | 「allow 只认精确子集」用例用 `src/**`（斜杠，非段级模式）作为反例，只证明了「字符串不包含」，没有钉住段级收窄语义 | 委托链只能借 denyPaths 收窄，契约表达力空洞；改语义时无判据可依 | C3 实现段级包含（path/host/cmd 三套同口径）+ 重写用例 |
| R15-Q4 | 中 | anchor.controller.ts:49-50 + tests/memory-knowledge.test.ts | `sourceType` 直接 `as SearchAnchorsOptions['sourceType']` 强转，0 条判据覆盖非法值 | 非法枚举静默返回 0 条（像「没数据」而不像「参数错」），调用方无法感知 | C6 枚举白名单 fail-closed 400 + 新判据 |
| R15-Q5 | 中 | anchor.controller.ts:50 | `parseInt(limit)` 无校验；service 把 NaN 静默当 50（调用方没要过 50） | 「默认 20」契约被运行期改成 50；负数/超界靠 service 夹逼，控制器层无契约 | C7 纯函数解析（非法→400，越界→夹逼 [1,500]）+ 新判据 |
| R15-Q6 | 中 | tests/artifacts-panel.test.ts:183-188 | 20MB 上限只测了 MAX+1 必拒，未测「等于 MAX 应允许」 | 边界写成 `>=` 也全绿（判据只钉住了一侧） | C9 补等于 MAX 用例 + 变异探针证明非恒真 |

### 方向二（内循环：以代码质量审代码逻辑 · 抓裸奔）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R15-L1（P-03） | 高 | governance/budget-authority.ts:123-126 | `trip()` 置 `openedAt=0` → 下一次 `probe()` 的 `now-0<1000` 恒 false → 手动跳闸被立即闭合（无冷却窗）；实测 probe 立刻返回 true | 运维手动跳闸形同虚设；与 recordVelocity 跳闸口径不一 | C1 trip 记录 `this.now()`；probe 冷却窗内不闭合 |
| R15-L2（P-04） | 中 | governance/resource-memory.ts:118-126 | `retrieveWithBudget` 遇首个 `used+len>limit` 即 `break` → 同层后续更短记忆永不可达（实测返回 []）；未命中查询的长条目也会提前截断 | 检索少给结果，且与「按预算裁剪」语义不符 | C2 break→continue（跳过超预算条继续） |
| R15-L3（P-05） | 中 | governance/permission-contract.ts:127-148 | `mergeConstraints` 的 `subset` 只认精确串：父 `['**']` 不能收窄为 `['src.**']`（只能借 denyPaths）；与 decision-audit 的段级匹配口径脱节 | 委托链无法表达「把 ** 收窄成 src.**」，只能反向用 deny 兜 | C3 段级包含（path/host/cmd 三套） |
| R15-L4（P-06） | 中 | governance/orchestration.ts:162-167 | `topoSortDAG` 对引用未知节点的边：源未知 → `adj.get(u)!` TypeError；目标未知 → `indeg.get(v)!+1` 得 NaN → **静默丢边并返回不完整拓扑序**（实测无异常） | fail-open 的裸奔断言 + 静默丢边比 TypeError 更危险 | C4 未知节点 fail-closed 抛 `Unknown node in edge` |
| R15-L5（P-07） | 中 | governance/decision-audit.ts:198-199 | `needsAsk` 用 `resource.includes('delete')` 子串启发式：实测 `src.deleted` / `notes.delete-me` 也进人工审批档（ask） | 误报（把普通写路径当删除）+ 口径与段级资源匹配不一致 | C5 段级 `delete` 段匹配 |
| R15-L6（P-13） | 中 | controllers/anchor.controller.ts:49 | `sourceType` 未校验（裸强转 `as`） | 脏值静默过 SQL → 0 条 | C6 白名单枚举校验（fail-closed 400） |
| R15-L7（P-14） | 中 | controllers/anchor.controller.ts:50 | `parseInt(limit)` NaN → service 静默落 50；负数/超界仅靠 service 夹逼 | 「默认 20」契约名存实亡；脏参数无显式拒绝 | C7 纯函数解析（默认 20 / 非法 400 / 夹逼 [1,500]） |
| R15-L8（P-08） | 中 | services/artifacts/artifact.service.ts:112-117 | `open(abs,'r')` 先于 `isFile()`：POSIX 下 artifact_path 指向 FIFO/设备文件时 open 可阻塞（沙箱内 Agent 可 mkfifo），端点无超时 | 低概率 DoS（当前客户端调用面小） | C8 open 前 stat 拒非普通文件（open 后 fstat 仍为权威） |
| R15-L9（P-12） | 低 | tests/artifacts-panel.test.ts | 20MB 精确边界（=MAX 允许）无判据 | 见 Q6 | C9 补用例 + 变异验证 |

### 咬合对账（质量空转 ↔ 逻辑裸奔）

| 对账 | 说明 |
|---|---|
| Q1 ↔ L1 | trip 用例只测状态不测冷却窗 ↔ trip 无冷却窗：C1 先补 probe 用例（红 1 failed：probe 立刻 true）→ trip 记 now → 绿 |
| Q2 ↔ L2 | 用例把超预算条放末尾 ↔ break 饿死后续：C2 用「超长首条 + 短命中条」钉红（红 1 failed：返回 []）→ continue → 绿 |
| Q3 ↔ L3 | allow 子集只见「精确串」↔ 段级收窄裸奔：C3 三套段级包含 + 用例重写（窄化/放大/父**） |
| Q4 ↔ L6 | anchor 无枚举判据 ↔ sourceType 裸强转：C6 非法值先钉红（不抛异常）→ 枚举校验 → 绿 |
| Q5 ↔ L7 | anchor 无 limit 判据 ↔ parseInt NaN 落 50：C7 纯函数 + 用例（NaN/负数/0/超界/默认） |
| Q6 ↔ L9 | 上限只钉一侧 ↔ 边界无判据：C9 补 =MAX 用例 + `>` 改 `>=` 变异探针 → 红 → 还原 → 绿 |
| Q6 ↔ L8 | 制品非普通文件路径无判据 ↔ open 先于 stat：C8 目录用例在 Windows 上修复前后同为「不是普通文件」（红未复现）→ 判据为回归锁；FIFO 阻塞路径仅 POSIX 可验（新用例在 win32 跳过），登记为剩余风险 |

## 阶段二 · 变更单（9 张全绿）

| 编号 | 类型 | 来源 | 位置 | 改动 | 红→绿 |
|---|---|---|---|---|---|
| R15-C1 | 修复 | 空转 Q1 / 裸奔 L1（P-03） | governance/budget-authority.ts::trip | `openedAt=0` → `openedAt=this.now()`（与 recordVelocity 同口径） | 红 1 failed（probe 立刻 true）→ 绿 16/16 |
| R15-C2 | 修复 | 空转 Q2 / 裸奔 L2（P-04） | governance/resource-memory.ts::retrieveWithBudget | 超预算条 `break` → `continue`（跳过继续） | 红 1 failed（返回 []）→ 绿 12/12 |
| R15-C3 | 增强 | 空转 Q3 / 裸奔 L3（P-05） | governance/permission-contract.ts | 新增 `pathPatternSubset` / `hostPatternSubset` / `cmdPatternSubset`（与 decision-audit 三匹配器同口径）；`mergeConstraints` 的 allow 三表改用段级包含；用例重写为「父 ** 收窄 src.** / 放大拒绝 / 三套口径」 | 新语义用例替换旧「精确子串」断言；绿 16/16 |
| R15-C4 | 增强 | 裸奔 L4（P-06） | governance/orchestration.ts::topoSortDAG | 边端点未知 → `throw new Error('Unknown node in edge: u -> v')`（此前源未知 TypeError、目标未知静默丢边） | 红 1 failed（无异常）→ 绿 12/12 |
| R15-C5 | 修复 | 裸奔 L5（P-07） | governance/decision-audit.ts::decide | `resource.includes('delete')` → `hasDeleteSegment`（按 '.' 分段后整段 === 'delete'） | 红 1 failed（src.deleted 得 ask）→ 绿 16/16 |
| R15-C6 | 增强 | 空转 Q4 / 裸奔 L6（P-13） | controllers/anchor.controller.ts + memory/anchor.repository.ts | 导出 `ANCHOR_SOURCE_TYPES` 白名单 + `isAnchorSourceType`；search 对非法 sourceType 抛 400 VALIDATION_ERROR | 红 1 failed（不抛）→ 绿 5/5（新判据文件） |
| R15-C7 | 增强 | 空转 Q5 / 裸奔 L7（P-14） | controllers/anchor.controller.ts | 新增导出纯函数 `parseAnchorSearchLimit`（缺省 20 / `^\d+$` 否则 400 / 夹逼 [1,500]），search 改用它 | 红 1 failed（limit=abc/-5 不抛）→ 绿（含 7 条纯函数断言） |
| R15-C8 | 增强 | 裸奔 L8（P-08） | services/artifacts/artifact.service.ts::get | resolveWithinSandbox 之后、open 之前 `stat` 拒非普通文件（`artifact 不是普通文件`）；open 后 fstat 仍为大小/类型权威 | Windows 上目录用例修复前亦绿（open('.','r') 成功）→ 判据为回归锁；新增 POSIX FIFO 用例（win32 跳过）；见剩余风险 |
| R15-C9 | 增强 | 空转 Q6 / 裸奔 L9（P-12） | tests/artifacts-panel.test.ts | 补「= MAX_ARTIFACT_READ_BYTES 可读」用例；变异探针把 `>` 改 `>=` → 该用例 1 failed → 还原 → 绿 | 变异红 1 failed → 还原绿 13/13 |

### 关键改动片段（摘）

- C1 `budget-authority.ts`：
  `if (l) { l.circuit = 'open'; l.openedAt = this.now(); }`
- C2 `resource-memory.ts`：
  `if (used + mem.length > limit) continue;`
- C3 `permission-contract.ts`：
  `const allowPaths = subset(requested.allowPaths, parent.allowPaths, pathPatternSubset);`（hosts/cmds 同理）
- C4 `orchestration.ts`：
  `if (!adj.has(u) || !indeg.has(v)) throw new Error(\`Unknown node in edge: ${String(u)} -> ${String(v)}\`);`
- C5 `decision-audit.ts`：
  `function hasDeleteSegment(resource: string): boolean { return resource.split('.').some((seg) => seg === 'delete'); }`
- C6/C7 `anchor.controller.ts`：
  `if (rawSourceType !== undefined && !isAnchorSourceType(rawSourceType)) throw new AppError(ErrorCode.VALIDATION_ERROR, ...);`
  `limit: parseAnchorSearchLimit(getQueryParam(req, 'limit'))`
- C8 `artifact.service.ts`：
  `const pre = await stat(abs); if (!pre.isFile()) throw new ArtifactNotFoundError(\`artifact 不是普通文件: ${row.artifact_path}\`);`

## 阶段三 · 测试备注

| 判据 | 位置 | 目的 | 运行 | 预期 |
|---|---|---|---|---|
| R15-C1 用例 | tests/governance-budget.test.ts（16 用例） | trip 后 probe 冷却窗（1000→1500 不闭合，2000 闭合） | `cd server && node node_modules/vitest/vitest.mjs run tests/governance-budget.test.ts` | 16/16 |
| R15-C2/C4 用例 | tests/governance-orchestration.test.ts（12 用例） | 超预算跳过 / 未知节点 fail-closed | `… run tests/governance-orchestration.test.ts` | 12/12 |
| R15-C3/C5 用例 | tests/governance-contract.test.ts（16 用例） | 段级前缀收窄 + 反放大；needsAsk 段级 delete | `… run tests/governance-contract.test.ts` | 16/16 |
| R15-C6/C7 判据 | tests/anchor-query-validation.test.ts（新，5 用例） | sourceType 枚举 400；limit 解析/夹逼/400；合法值回归锁 | `… run tests/anchor-query-validation.test.ts` | 5/5 |
| R15-C8/C9 判据 | tests/artifacts-panel.test.ts（13 用例） | 非普通文件消息回归锁；POSIX FIFO（win32 跳过）；=MAX 可读 | `… run tests/artifacts-panel.test.ts` | 13/13 |
| 回归锁 | tests/memory-knowledge.test.ts（14）+ tests/artifacts-panel-http.test.ts（7） | anchor 归属/LIKE 转义；制品 HTTP 面 | 同上 | 全绿 |

- 本轮 7 个相关文件合跑：**83 用例全绿**（13+7+16+16+12+5+14）。
- 变异探针（C9）：`st.size > MAX` 临时改 `st.size >= MAX` → artifacts-panel 1 failed（`ArtifactTooLargeError … 实际 20971520`）→ 还原 → 13/13 绿（证明新边界判据非恒真）。

## 阶段四 · 验收对账表（本轮 9 张单）

| 编号 | 轮次 | 类型 | 来源 | 处理 | 验收状态 |
|---|---|---|---|---|---|
| R15-C1 | 15 | 修复 | 空转 Q1 / 裸奔 L1（P-03） | trip 记录跳闸时刻（冷却窗语义） | 验收绿 |
| R15-C2 | 15 | 修复 | 空转 Q2 / 裸奔 L2（P-04） | retrieveWithBudget break→continue | 验收绿 |
| R15-C3 | 15 | 增强 | 空转 Q3 / 裸奔 L3（P-05） | allow 段级前缀收窄（三套包含函数） | 验收绿 |
| R15-C4 | 15 | 增强 | 裸奔 L4（P-06） | topoSortDAG 未知节点 fail-closed | 验收绿 |
| R15-C5 | 15 | 修复 | 裸奔 L5（P-07） | needsAsk 段级 delete 匹配 | 验收绿 |
| R15-C6 | 15 | 增强 | 空转 Q4 / 裸奔 L6（P-13） | anchor sourceType 枚举 400 | 验收绿 |
| R15-C7 | 15 | 增强 | 空转 Q5 / 裸奔 L7（P-14） | anchor limit 解析/夹逼/400 | 验收绿 |
| R15-C8 | 15 | 增强 | 裸奔 L8（P-08） | 制品 open 前 stat 拒非普通文件 | 验收绿（回归锁；POSIX FIFO 用例本机跳过） |
| R15-C9 | 15 | 增强 | 空转 Q6 / 裸奔 L9（P-12） | 制品 =MAX 边界判据 + 变异验证 | 验收绿 |

## 守护门禁（独立复验 · 实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run`（cwd=server） | **447 文件 / 3701 用例全绿**（基线 446/3689；+1 文件 +12 用例；failed=0，pending=0） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | 83=83，独立读取键=1 OK | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | 1173 文件 / 1173 达标 / 0 越线（存量豁免 93 件；较上轮 +1 = 新判据文件） | 0 |
| D4 漂移 | `.self-upgrade/baseline.json`（624 protected） | 本轮 12 个改动文件逐一核对 **0 命中 protected** → 0 新增哈希漂移；新增 tests/anchor-query-validation.test.ts 待人工 --baseline 纳入 | — |

## 悬置项（P-01..P-22）处置总表

| 编号 | 处置 | 说明 |
|---|---|---|
| P-01 asyncHandler | 判定=接线，**下一轮执行** | 文档/ADR-008/规格已声明「统一 asyncHandler 包装」，实际 8 个 route 文件 11 处内联 `void x().catch(next)` 与 asyncHandler 完全等价（零行为变化）→ 接线优于删除；本轮容量让位给缺陷类 |
| P-02 redirect-headers | 裁决=文档化，不扩表 | 只认已登记敏感头 + 已登记凭据词根；不扩裸 `*-key` 通配（防误伤 cache-key / idempotency-key 类）；后续轮补负例 |
| P-03 trip 冷却窗 | **本轮已修（C1）** | — |
| P-04 retrieveWithBudget break | **本轮已修（C2）** | — |
| P-05 allow 精确串收窄 | **本轮已增强（C3）** | — |
| P-06 topoSortDAG 未知节点 | **本轮已增强（C4）** | 实测比登记更严重：目标未知会静默丢边 |
| P-07 needsAsk 子串启发式 | **本轮已修（C5）** | — |
| P-08 FIFO/设备文件阻塞 | **本轮已增强（C8）** | stat-before-open；POSIX FIFO 判据随判据文件落地（win32 跳过） |
| P-09 realpath→open TOCTOU | 裁决=保留登记 | 需与 fs 写权限联动；O_NOFOLLOW 跨平台语义差异大；open 后 fstat 已是权威，剩余窗口仅在 swap 瞬间 |
| P-10 artifact list 无分页 | 裁决=接受现状 | 加 limit 是契约变更，需产品裁决；当前客户端调用面小 |
| P-11 二进制/非 UTF-8 解码 | 裁决=后续轮（契约扩展） | 加 binary 标记属响应契约扩展，需产品裁决；当前制品由 executor 写成 JSON |
| P-12 =MAX 边界判据 | **本轮已补（C9）** | 变异探针证明非恒真 |
| P-13 sourceType 无枚举校验 | **本轮已增强（C6）** | — |
| P-14 parseInt(limit) NaN 落 50 | **本轮已增强（C7）** | — |
| P-15 rsi RUN_MAX_ROWS=50 | 裁决=接受现状 | 保守上限；扩大窗口拉高每 tick 成本；>50 条口径失真已登记 |
| P-16 rsi 命名拼写 | 裁决=接受现状 | 导出面契约；重命名收益低、破坏外部 import 风险高 |
| P-17 rsi cron L/W/# 与 DST | 裁决=接受现状 | 文档已声明不支持 L/W/#；DST 未专门处理属已知限制 |
| P-18 rsi resolveRunTarget 占位分支 | 后续轮清理 | 需先确认 registry 静态 9 家后删除不可达分支 |
| P-19 rsi scheduler.service.ts 冗余 cast | 裁决=接受现状（protected） | 该文件在 protected 清单，按 D4 红线不动 |
| P-20 regex-safety 有意误拒 | 裁决=接受现状 | 文件头已声明（保守误拒）；`{,3}` 按有界处理为保守选择 |
| P-21 治理层默认休眠 | 裁决=维持默认休眠 | runtime 已构造并注入 gateFor，但 issueRoot/issueBudget/delegateFor/delegateBudget 无生产调用点 → gateFor 返回 undefined → 闸不启用；启用会改变每个工具调用的准入行为（向后兼容红线），需产品裁决签发流程 |
| P-22 AnchorService 模块级 _db/setDb | 裁决=保留 | 被 protected 的 tests/self-upgrade/anchor.test.ts 用作夹具；生产走构造器注入 |

## 收口与剩余风险

- 最高价值产出：把轮 10-14 登记的悬置项逐条裁决——9 张变更单落地（3 修复 + 6 增强），实测并修掉 5 处真实缺陷：① 手动 trip 无冷却窗（probe 立刻闭合）；② retrieveWithBudget 的 break 饿死同层后续命中；③ topoSortDAG 未知节点：源未知 TypeError / 目标未知**静默丢边**；④ decide 的 `includes('delete')` 把 `src.deleted` 误报进审批档；⑤ anchor 查询面 sourceType 裸强转 + limit NaN 静默落 50。另把委托 allow 收窄升级为段级包含（P-05），制品读取前加 stat 拒非普通文件（P-08），补齐 20MB 精确边界判据（P-12，变异探针验证）。
- 全量 447 文件 / 3701 用例、typecheck、env 闸、arch-drift、棘轮 1173/1173 全绿；D4 零新增漂移（0 protected 命中）。
- 剩余风险：
  1. D4（人工）：5 条既有漂移（轮 1-8 既有）未重锚；新增 tests/anchor-query-validation.test.ts 需人工 --baseline 纳入。
  2. C8 的 FIFO 阻塞路径需 POSIX 环境验证（本机 Windows，mkfifo 用例被跳过）；Windows 上目录用例修复前后同为「不是普通文件」，因此该判据是回归锁而非红→绿。
  3. C3 语义变更（有意）：delegate 的 allow 列表现在接受段级收窄（父 `**` → 子 `src.**`）；旧用例「父 ** 下 'src/**' 被拒」已按新口径重写为「段级收窄 / 放大拒绝」。行为面：此前 fail-closed 拒绝的合法收窄现在放行（只放行子集，不会放大）。
  4. C5 语义变更（有意）：`fs.write` 资源含 `delete` 整段才进 ask（`src.delete` / `src.delete.file`）；`src.deleted`、`notes.delete-me` 不再误报。若调用方曾依赖子串误报作为「更严」的信号，属放宽（但仍受 deny/allow 表约束）。
  5. C6/C7 行为面收紧（有意）：`GET /api/v1/anchors` 非法 sourceType / 非法 limit 从「静默 0 条 / 静默 50 条」改为 400 VALIDATION_ERROR；合法值不变（缺省 20，上限 500）。
  6. 未动（裁决接受现状）：P-09 TOCTOU、P-10 list 分页、P-11 二进制解码、P-15..P-17/P-19/P-20 登记项、P-21 治理层休眠、P-22 模块级 _db。
  7. 下一轮候选：P-01 asyncHandler 接线（重构，8 route 文件 11 处）、P-02 负例、P-18 不可达分支清理、P-11 二进制契约。
  8. 日志落盘：RSI-REVIEW-LOG-NEW.md 不在写范围→本轮记录在 docs/review/round15-governance-pending.md（本文件）；全量测试汇总计数在 docs/review/round15-vitest.json。
