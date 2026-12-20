# RSI-REVIEW-LOG-NEW42 · 双循环互审（承接 NEW41）

> 轮次铁律：上一轮未验收绿不开下一轮；上一轮补的判据下一轮流用；跨轮同因只登记一次。
> 承接说明：NEW41 已覆盖 `services/agent/`、`services/rsi/defect-registrar`、`scripts/`、`client/stores`。
> 本轮换靶区，不重复登记同因问题。

## 轮次表

| 轮 | 靶区 | 状态 |
|---|---|---|
| 轮 1 | `server/src/services/judge/`（判据塔证据面：criteria / judge.evidence / controlled-release） | 进行中 |
| 轮 2 | `server/src/tools/builtin/`（路径与执行安全面：path-jail / path-lexical / hardlink-guard） | 待开 |
| 轮 3 | `server/src/tools/builtin/`（HTTP 与进程面：http-request.classify / transport / process-tree） | 待开 |
| 轮 4 | `client/src/components/agent/`（审批与运行态呈现） | 待开 |

---

## 轮 1 · `server/src/services/judge/`

### 阶段一：双清单

#### 方向一（以逻辑审质量：抓空转/假绿）

- **A-1（空转，P1）· 受控发布开关不可达，三个机制恒关**
  - 位置：`server/src/services/rsi/controlled-release.ts:10`
  - 现象：`RSI_RELEASE_FLAG = '/workspace/codelens/server/workspace/.runtime_view/controlled-release.flag'` 是写死的**外部绝对路径**。本仓库实际根是 `D:\Data\TeleAgent的工作空间\codelens-workbench`，`server/workspace/` 下只有 `.codelens` / `acct-data` / `eval`，**没有 `.runtime_view/`**。`existsSync` 恒 false ⇒ `rsiReleaseOn()` 恒 false。
  - 风险：三个消费者同时恒关——`generationStart`（判据证据的 run 边界）、`releaseCriteria`（判据指纹与差分）、`update.service.ts:279`（RSI 更新路径）。机制写完了、判据没有、路径不可达 = 纯装饰。尤其 `releaseCriteria` 恒返回 `{}`，判据差分账本永远为空，而账本正是「判据被谁拧过」的唯一证据。
  - 修复方向：开关落点改为**相对仓库推导**；并补一条判据钉死「开关必须落在 server 根内」。

- **A-2（空转，P2）· 「两个证据函数必须同口径」只写在注释里，无判据**
  - 位置：`server/src/services/judge/judge.evidence.ts:154-155`
  - 现象：注释明写「必须与 collectEvidence 用同一份映射（含 exit_code），否则 exec 会话的 digest 会与快照恒不相等，被判成证据漂移的假红」。但这条不变式**没有任何测试守着**，且 approvals 一侧已经违反了它（见 B-1）。
  - 风险：任何一侧单独改口径 ⇒ 全量 exec 会话恒判「证据漂移」假红，而假红比假绿更容易被当成噪声关掉。
  - 修复方向：把「同口径」从注释升级为**结构**——两个调用点共用同一个取数函数，口径不可能分叉。

#### 方向二（以质量审逻辑：抓裸奔）

- **B-1（裸奔，P1）· approvals 证据缺 run 边界，与 toolCalls 读两个时间窗**
  - 位置：`server/src/services/judge/judge.evidence.ts:33-36`（`collectEvidence`）与 `:157-160`（`currentEvidenceDigest`）
  - 现象：`SELECT status, decision FROM approvals WHERE session_id = ?` —— **只按会话取，无 `created_at` 过滤**。同一份 `JudgeEvidence` 里，`toolCalls` 走 `generationStart(runStartedAt)` + `created_at >= start`，`planAdmission` 也走同一过滤，唯独 `approvals` 取全会话。
  - 风险：开关一旦打开（A-1 修好后就会打开），`approval.friction` 在长会话里读的是**历史累计拒绝率**，本轮判决被历史污染（假红/假绿双向）；更贵的是 `decided.length === 0 → unexec` 这条 C4 诚实分支几乎不可达——「本轮没发生审批」被伪装成「本轮摩擦率 X%」。
  - 修复方向：抽 `evidenceApprovals()`，与 `evidenceToolCalls()` 共用同一 `generationStart` 口径；两个调用点共用它。

- **B-2（裸奔，P3）· `approval.friction` 的 decision 字面量靠约定，不靠类型**
  - 位置：`server/src/services/judge/criteria.ts:214`（`a.decision === 'reject'`）对 `types.ts:71`（`decision: string | null`）
  - 现象：判据硬编码 `'reject'`，证据类型却是裸 `string`。DB 侧 `CHECK (decision IN ('allow_once','allow_session','reject','revised'))` 兜住了，所以当前不会错；但类型层没锁死，任何一处写入新字面量（如 `'denied'`）都会让拒绝率静默变 0。
  - 处置：**登记不修**。理由——DB CHECK 已是机器闸，改类型会牵动 `approvals` 仓储与 4 处调用方，收益低于风险；留作后续轮次（若引入新 decision 字面量必须先改 CHECK）。

### 阶段二：修复 + 精炼 + 增强

| 档位 | 文件 | 内容 |
|---|---|---|
| 修复 | `services/rsi/controlled-release.ts:10-19` | `RSI_RELEASE_FLAG` 由写死外部绝对路径改为 `path.join(serverRoot,'workspace','.runtime_view','controlled-release.flag')`；`rsiReleaseOn` / `generationStart` 增加可选 `flagPath`（仅单测注入，生产不传） |
| 修复 | `services/judge/judge.evidence.ts` | 新增 `evidenceApprovals()`：与 `evidenceToolCalls()` 共用 `generationStart` 口径，补 `created_at >= start` |
| 精炼 | `services/judge/judge.evidence.ts:33` / `:157` | 两处逐字相同的内联 `SELECT status, decision FROM approvals` 收敛为一次调用 |

**为什么 A-1 是「修复」而不是「增强」**：开关不是缺功能，是功能存在但永远打不开。`existsSync('/workspace/codelens/...')` 在 Windows 部署上解析到 `D:\workspace\...`，在 Linux 上解析到根目录下不存在的路径——两种部署都恒 false。改后语义不变（文件缺席仍 OFF），只是开关变得可打开。

**为什么 B-1 必须与 A-1 同轮修**：B-1 的过滤条件挂在 `generationStart` 上，而 `generationStart` 恒返回 undefined。只修 B-1 不修 A-1 = 写了一段永不执行的过滤；只修 A-1 不修 B-1 = 开关一打开，approvals 与 toolCalls 立刻读两个时间窗。两条必须同轮，否则任一条单独落地都是新的空转。

**精炼等价性**：`collectEvidence` 与 `currentEvidenceDigest` 原本是逐字相同的两条 SQL + 相同参数；收敛为同一函数后，开关 OFF 时两者仍返回全会话（逐字节等价），开关 ON 时两者同时收窄（等价于「本该如此」）。

### 阶段三：测试备注

- 文件：`server/tests/judge-evidence-run-scope.test.ts`（新建，9 用例）
- 目的：钉死 A-1（开关可达）、B-1（approvals run 边界）、A-2（两调用点同口径）
- 运行：`cd server && npx vitest run tests/judge-evidence-run-scope.test.ts`
- 预期：9/9 通过
- **破坏夹具实证（已执行，非声称）**：把 `evidenceApprovals` 的 `created_at >= ?` 去掉后重跑 → **3 条红**：
  - 「开关打开时只取 run 起点之后的审批」：`expected length 1 but got 3`
  - 「run 内无审批但会话有历史拒绝 → 必须是 unexec」：**`expected 'fail' to be 'unexec'`** ← 这一条实证了假绿机制本身：无过滤时「本轮零审批」被判成 `fail`（历史 100% 拒绝率），C4 的诚实分支被吃掉
  - 「toolCalls 与 approvals 取同一 run 窗口」：`expected length 1 but got 2`
  还原后 9/9 复绿。闸不是永真。

### 验收

| 项 | 结果 |
|---|---|
| `tsc --noEmit`（server） | 0 错误 |
| `tests/judge-evidence-run-scope.test.ts` | 9/9 |
| `tests/judge-service.test.ts` | 17/17 |
| `tests/judge-criteria.test.ts` | 27/27 |
| `tests/judge-layer-coverage.test.ts` | 9/9 |
| 轮 1 合计 | 62 用例全绿 |

**轮 1 判定：绿。** 开轮 2。

---

## 轮 2 · `server/src/tools/builtin/`（路径与执行安全面）

### 阶段一：双清单

（待填）
### 阶段一：双清单

#### 方向一（以逻辑审质量：抓空转/假绿）

- **A-3（空转，P3）· 「唯一实现」的注释与代码不符**
  - 位置：`server/src/tools/builtin/path-jail.ts:330`（注释）对 `:280-295`（`tryAllowedDirsSync` 内联循环）
  - 现象：注释写「「最近存在祖先 + 重新挂接剩余段」的**唯一实现**（原先四份：同步/异步 × 主路径/allowDirs，见 NEW11 S1-2）」。但 `tryAllowedDirsSync` 里仍内联着一份逐行同构的循环，`tryAllowedDirsAsync` 却已委托 `nearestExistingAncestorAsync`。同步侧仍是两份实现。
  - 风险：两份同构实现靠人眼保持同步。任何一侧修了边界（例如「到根仍不存在」的返回口径），另一侧静默保留旧行为，而注释会让人以为只有一处要改。这是「注释声称的不变式没有判据守着」的典型。
  - 修复方向：同步侧委托 `nearestExistingAncestorSync`，让「唯一实现」从注释变成结构。

#### 方向二（以质量审逻辑：抓裸奔）

- **B-3（裸奔，P2）· 项目根闸的祖先判定是传递闭包，盘根也能过闸**
  - 位置：`server/src/tools/builtin/path-jail.ts:261`
  - 现象：`if (within(realTarget, realDir) || within(realDir, realTarget))`。第二个 `within` 判的是「授权目录在 realTarget 之内」，即 **realTarget 是授权目录的任意祖先**。注释与既有判据（`tests/tool-test-run-project-root.test.ts:57`「src 被授权 → server 可作根」）描述的都是**上一级**，实现却允许一路上溯到盘根。
  - 风险：`root: "D:\\"`（POSIX 下 `"/"`）能通过闸，成为 `test.run` / `type.check` / `agent.verify` 的 cwd。这些工具会在该目录执行 `npx vitest` / `tsc`，命中祖先目录里任何 `package.json` / `vitest.config.ts`。盘根当项目根没有任何合法用途，属于纯放大面。
  - 修复方向：排除盘根（`dirname(p) === p`）；非盘根祖先按原意图保留（monorepo「整包当项目」仍可用），并补判据钉死「盘根必须被拒」。

- **B-4（裸奔，P3）· `WINDOWS_RESERVED` 在 POSIX 上也无条件生效**
  - 位置：`server/src/tools/builtin/path-lexical.ts:82`
  - 现象：`con` / `nul` / `aux` 在 POSIX 是合法文件名，但判据不分平台一律拒绝。
  - 处置：**登记不修**。理由——这是**过拒**（fail-closed）而非漏拦，方向安全；改成按平台判会放宽边界，收益是「POSIX 上能建名为 con 的文件」，风险收益不成比例。留作后续轮次。
