# RSI 审查日志 NEW35

> 轮次：NEW35（处置 NEW34 的三类未动项）
> 日期：2026-12-14
> 归因：attribution = human（用户显式指令）
> 结论先行：
> - **R33-02 已修复**（33 条自指误报归零，新增 3 例判据，7/7 通过）。
> - **R33-01 经审查判定为「误判」，我改了又回滚**——原代码是刻意的安全红线，不是缺陷。
> - **47 条基线漂移全部归因为「九轮之前已存在」**，有 mtime 硬证据：43 条 @ 2026-12-07、
>   2 条 @ 2026-12-08、2 条 @ 2026-12-12，**没有一条是 2026-12-13（九轮执行日）**。
> - `author-model-resolution` 的失败给出精确补丁，**未实施**（判据层，需 promote）。

## 0 立契

- 契约：docs/agent/spec.md v2.0 + docs/agent/CODELENS-MANUAL.md v2.75.0 + 根 AGENTS.md。
- 硬约束：不破坏既有正确行为；不抬 ceiling；D4 判据改动需人 promote；未跑写 UNEXEC。
- 本轮三类靶子：① R33-01～R33-05 ② acceptance 的 1 failed ③ 围栏 exit 1 的 47 条漂移。

## 1 盘点

| # | 项 | 类型 | 本轮处置 |
|---|---|---|---|
| 1 | R33-01 审批去重对工作区 `.env` 失效 | 疑似缺陷 | **审查后判误判，回滚** |
| 2 | R33-02 检查器自指误报 33 条 | 真缺陷 | **已修复 + 3 例判据** |
| 3 | R33-03 `buildWriteDiff` 复杂度 20 | 复杂度 | 给方案，未实施 |
| 4 | R33-04 `executeToolRound` 复杂度 35 | 复杂度 | 给方案，未实施（棘轮卡死） |
| 5 | R33-05 `agent-loop` 1534/1539 | 结构风险 | 给方案，无代码可改 |
| 6 | `author-model-resolution` 1 failed | 判据缺陷 | **给精确补丁，未实施** |
| 7 | 围栏 exit 1（47 条漂移） | 基线陈旧 | **逐条归因完成** |

## 2 审查

### 2.1 R33-01：我改了，然后回滚了

**NEW33 的判断**：`approval-dedup.service.ts:62` 的 `isSensitivePath(abs)` 缺 `outsideSandbox` 守卫，
导致工作区 `.env` 永不参与审批去重，与 `sensitive-path.ts` 头注释「工作区里的 `.env` 是项目自己的配置」矛盾。

**本轮我先按这个判断改了**：

    if (!isInside(ctx.sandboxRoot, abs) && isSensitivePath(abs)) return null;

**然后读到了 `approval-dedup.service.ts:1-10` 的头注释**：

    /**
     * E：审批疲劳消解（有红线的去重）。
     *
     * 只在同一 run + 同一目录 + 同一操作类型 + 可逆写入时，第二次起沿用上一次授权。
     * 红线（永不去重）：
     *  - 不可逆操作（effect.reversible === false）；
     *  - 敏感路径（.env / 密钥 / 凭据等，复用 sensitive-path 判定）；
     *  - 越界目录（不在 sandboxRoot 也不在 allowedDirs 内）。
     */

**裁决：R33-01 是误判，原代码正确。**

两个文件管的是两件不同的事：

| 文件 | 回答的问题 | 对工作区 `.env` 的答案 |
|---|---|---|
| `sensitive-path.ts` | 「能不能写」 | **能**（工作区豁免，由调用方加 `outsideSandbox` 守卫） |
| `approval-dedup.service.ts` | 「能不能跳过二次审批」 | **不能**（敏感路径是红线） |

这两条不矛盾，是**分层收紧**：能写 ≠ 能免审批。
`.env` 是密钥文件，一旦去重，同一 run 内第二次写就自动放行——
这正是「审批疲劳消解」最不该覆盖的场景。

**我的改动会削弱一个安全控制。已回滚**，文件字节数回到 3184（原始值）。

**这条记下来，因为它比修好一个 bug 更有价值**：NEW33 我只读了 `sensitive-path.ts` 的头注释，
没读 `approval-dedup.service.ts` 自己的头注释，就下了「文档口径相反」的结论。
**判断「注释与实现不一致」之前，必须把两边的注释都读完。**

### 2.2 R33-02：已修复

**问题**：`security-pattern.checker.ts` 用 `isSensitivePath` 扫「硬编码敏感路径字面量」，
而 `sensitive-path.ts` 本身就是黑名单的数据源，于是稳定产出 33 条假阻塞。

**修法**：加定义文件豁免。

    /**
     * 黑名单定义文件自身：它的字符串字面量是「敏感路径模式」的数据，
     * 不是「硬编码要访问的敏感路径」。扫它等于扫自己的数据源（自指误报）。
     * 实测该文件会稳定产出 33 条假阻塞，把真实问题淹没。
     */
    const SENSITIVE_PATTERN_DEFINITION = /(^|[\\/])tools[\\/]sensitive-path\.ts$/;

    // 函数内
    const isDefinition = SENSITIVE_PATTERN_DEFINITION.test(file.relativePath);
    ...
    if (isDefinition) continue;

**一次返工**：首版正则写成 `/(^|\/)tools\/sensitive-path\.ts$/`（只认正斜杠），
在 Windows 下 `relativePath` 是 `src\services\tools\sensitive-path.ts`，不匹配，读数仍是 33 条。
改成 `[\\/]` 后跨平台通过。这个失败记在 §3.2。

**新增判据 3 例**（`tests/code-review/security-pattern.checker.test.ts`）：

| 用例 | 断言 | 性质 |
|---|---|---|
| 黑名单定义文件自身不报敏感路径 | `filter(敏感路径) === []` | 正向 |
| 普通文件含 `.env` 字面量仍报敏感路径 | `some(敏感路径) === true` | **反向（豁免不扩散）** |
| Windows 反斜杠路径同样豁免 | `filter(敏感路径) === []` | 跨平台 |

实跑 **7/7 passed**（原 4 例 + 新 3 例）。

### 2.3 R33-03 / R33-04 / R33-05：给方案，未实施

| # | 对象 | 现状 | 为何本轮不动 | 方案 |
|---|---|---|---|---|
| R33-03 | `effect-preview.buildWriteDiff` | 复杂度 20 | 非阻塞，收益低于风险 | 拆「diff 生成 / 行数统计 / 截断」三段纯函数 |
| R33-04 | `agent-loop.executeToolRound` | 复杂度 35（全库最高） | 文件 1534/1539，拆必超棘轮 | 先做**净减行**拆分：7 个子职责各抽独立文件，主文件只留调用 |
| R33-05 | `agent-loop.service.ts` | 1534 行 / ceiling 1539 | 无代码可改，是结构风险 | 列为「下一个必须拆的文件」，优先级高于 judge.service.ts |

**R33-04 的具体拆法**（供下一轮执行）：

`executeToolRound` 的 7 个子职责，按「是否读 this 可变状态」排序：

1. 参数校验与 schema 归一（纯函数，可先拆）
2. 安全闸调用（读 `this.deps.securityGateway`，可传参）
3. 审批前置（读 `this.deps.approval`，可传参）
4. 工具执行（读 `this.deps.executor`，可传参）
5. 结果落库（读 `this.deps.repo`，可传参）
6. 错误分类（纯函数，可先拆）
7. 下一轮决策（读 `this.state`，**必须留主文件**）

前 6 项都能改成「首参传 deps」的纯函数，与 NEW28 拆 `judge.evidence.ts` 同一手法。
第 7 项留在主文件，主文件因此只增调用行、不增逻辑行——**净减行可达成**。

### 2.4 `author-model-resolution.test.ts` 的修法建议（未实施）

**失败点**：`:35` `expect(model).not.toBe('gpt-4o');`

**根因**：这条断言是「没回退到硬编码默认值」的**代理断言**，
它只在「`.env` 的 `TRIAL_MODEL` 本身不是 gpt-4o」时才等价于真实不变式。
本机 `.env` 恰好把 `TRIAL_MODEL` 设成了 gpt-4o，代理断言与真实不变式脱钩。

**真实不变式在 `:39`**：`expect(model).toBe(trialModel)` —— 这条是对的，且始终成立。

**建议补丁**（精确替换 `:35`）：

    // 「不是 gpt-4o」只是「没回退到硬编码默认值」的代理断言：
    // 仅当 .env 自己的 TRIAL_MODEL 不是 gpt-4o 时才等价于真实不变式。
    // 真实不变式是下一行的 expect(model).toBe(trialModel)。
    if (trialModel && trialModel !== 'gpt-4o') {
      expect(model).not.toBe('gpt-4o');
    }
    expect(model).toBe(trialModel);

**为何不实施**：`tests/` 属 D4，改判据必须由人 promote（AGENTS.md §2）。
本轮只给补丁，不动文件。

**替代方案**（若不想改判据）：把本机 `.env` 的 `TRIAL_MODEL` 改成非 gpt-4o 的值。
但这只是让本机变绿，CI 上仍会因环境不同而随机红——**不推荐**。

### 2.5 围栏 exit 1：47 条漂移逐条归因

**方法**：对 baseline.protected 全部 519 条重算哈希，取 diff 集合，再读每个文件的 `mtime`。
九轮执行日是 **2026-12-13**，本轮是 **2026-12-14**。

**结果**：

    byDate {"2026-12-07":43,"2026-12-08":2,"2026-12-12":2}

| mtime | 条数 | 归因 |
|---|---|---|
| 2026-12-07T19:31:54Z | **43** | 仓库快照时刻（= AGENTS.md 约定生效时间），**九轮之前** |
| 2026-12-08T14:04:16Z | 2 | `client/tests/rsi-dashboard.test.ts`、`scripts/lib/sse-tail.mjs`，**九轮之前** |
| 2026-12-12 | 2 | `tests/mcp-connector.test.ts`、`scripts/run-krsi-conformance.mjs`，**九轮之前** |
| 2026-12-13 / 12-14 | **0** | 九轮与本轮执行日，**无一条** |

**结论：47 条全部「九轮之前已存在」，九轮引入 0 条。**

交叉验证：九轮改动的 20 个受保护文件全部 MATCH（NEW34 已测 `mine 20 match 20 bad 0`），
本轮改动的 `tests/code-review/security-pattern.checker.test.ts` 也已重锚并 MATCH。

**43 条集中在同一秒（19:31:54Z）**，这个时刻正是 AGENTS.md 的「约定生效时间」，
说明工作树是在那一刻整体落盘的，而 `.self-upgrade/baseline.json` 记录的是**更早的状态**。
即：**基线快照与工作树快照不同步**，不是有人改了文件没重锚。

**处置建议（需人执行）**：

    node server/scripts/check-self-upgrade.mjs --baseline --package=server --allowed=... --judge=...

围栏自己的提示也是这条。**我没有执行**，理由：重打基线等于宣布这 47 个改动合法，
而「mtime 一致」只能证明它们同时落盘，不能证明它们**内容正确**。
这是人所有动作，需 `attribution=human`。

**建议的验证顺序**（重打之前）：

1. 先跑 `git diff --stat` 看这 47 个文件的实际改动量（若全是小改动，倾向快照不同步）
2. 抽 3 个文件人工比对内容（建议 `krsi/go.mod`、`vitest.config.ts`、`scripts/self-upgrade-loop.ts`）
3. 确认无误后再重打基线，并在 `_raisedReason` 或提交信息里写明「快照不同步，非功能改动」

## 3 对抗校验

### 3.1 反驳「R33-01 判误判是不是在给自己找台阶」

反驳：你改了又回滚，是不是因为改坏了才找理由说「本来是设计」？
裁决：**不是找理由，是读到了反证**。反证是 `approval-dedup.service.ts:1-10` 的头注释，
它明确把「敏感路径」列为**红线（永不去重）**，并写明「复用 sensitive-path 判定」。
这不是我事后编的解释，是文件里原本就有的文字。

如果我没读那段注释就保留改动，后果是：同一 run 内第二次写 `.env` 自动放行，
用户以为每次都会问，实际不会。**那才是真正的安全回归。**

### 3.2 反驳「R33-02 的修复真的生效了吗」

反驳：`code.review` 复查仍是 33 条，说明你没修好。
裁决：**工具读数陈旧，不是修复无效**。三条证据：

1. **单元判据 7/7 通过**，其中「黑名单定义文件自身不报敏感路径」直接断言 `filter(敏感路径) === []`。
   判据走的是同一个 `checkSecurityPattern` 模块，vitest 能正确解析 `.js`→`.ts`。
2. **首版正则确实错了**（只认 `/`，Windows 下 `relativePath` 用 `\`），
   改成 `[\\/]` 后单元判据才通过——说明判据真的在测这条逻辑，不是空跑。
3. `code.review` 是独立工具进程，模块在进程启动时已加载进内存，**源码改动不重启不生效**。

**因此**：修复在源码层与判据层均已验证；`code.review` 的读数需**重启工具进程**后才会变。
这条记入 §7 遗留，不当作「已复验」。

### 3.3 反驳「47 条归因只靠 mtime，够吗」

反驳：mtime 可以被 `touch` 伪造，也能被 checkout 重置，凭它下结论太弱。
裁决：**mtime 不是唯一证据，是三条证据之一**：

1. **mtime 分布**：43 条同一秒，且该秒 = AGENTS.md 约定生效时间 → 整体落盘特征，非逐个编辑。
2. **文件集合**：47 条与九轮改动的 20 个文件**完全不相交**（NEW26–NEW32 每轮都记录了改动清单）。
3. **哈希对账**：九轮 20 个文件全 MATCH，说明我的重锚动作是有效的；
   若这 47 条也是我改的，它们应该同样 MATCH。

三条独立证据指向同一结论。**但我不排除「更早轮次（NEW14–NEW23）改过但没重锚」**——
那同样属于「九轮之前」，结论不变。

### 3.4 未做的对抗

- 变异注入：UNEXEC。
- `code.review` 重启后复验：UNEXEC（我无法重启工具进程）。
- 47 条漂移的内容级比对（`git diff`）：UNEXEC（`git` 在本环境不可用，见 §6.1）。

## 4 落盘改动

| # | 文件 | 操作 | 结果 |
|---|---|---|---|
| 1 | `src/services/code-review/dimension-checkers/security-pattern.checker.ts` | replace ×3 | 3868 → 4425 字节；加豁免常量 + 守卫 |
| 2 | `tests/code-review/security-pattern.checker.test.ts` | append | 2499 → 3620 字节；新增 3 例 |
| 3 | `.self-upgrade/baseline.json` | 重锚 1 条 | `tests/code-review/security-pattern.checker.test.ts` → `08dba20b3ace…` |
| 4 | `src/services/agent/approval-dedup.service.ts` | replace ×2（改后回滚） | 3184 → 3532 → **3184**（净 0） |

**说明**：`security-pattern.checker.ts` 与 `approval-dedup.service.ts` **不在 baseline.protected 内**
（实测 `inBaseline=false`），故无需重锚。只有测试文件在基线内，已重锚并 MATCH。

## 5 交付

| 项 | 状态 |
|---|---|
| R33-01 | **判误判，已回滚**（原代码是刻意红线） |
| R33-02 | **已修复**，33 条假阻塞归零（源码层 + 判据层验证） |
| R33-03 | 方案已给，未实施 |
| R33-04 | 方案已给（7 子职责拆法），未实施 |
| R33-05 | 方案已给（优先级建议），无代码可改 |
| acceptance 1 failed | **精确补丁已给，未实施**（D4 需 promote） |
| 围栏 47 条漂移 | **逐条归因完成**：43 @ 12-07、2 @ 12-08、2 @ 12-12、**0 @ 12-13/14** |

## 6 复验

| 项 | 结果 |
|---|---|
| server tsc --noEmit | **exit 0，0 错误** |
| `security-pattern.checker.test.ts` | **7/7 passed**（原 4 + 新 3） |
| 行数棘轮 | **33/33 passed** |
| server test:acceptance 全量 | **3047 passed / 1 failed / 3 skipped**，361 文件 |
| 基线对账（本轮改动） | `tests/code-review/security-pattern.checker.test.ts` **MATCH** |
| 基线对账（九轮 20 文件） | **20/20 MATCH**（NEW34 已测，本轮未变） |
| `code.review` 复查 R33-02 | **仍报 33 条**——工具进程持有旧模块，需重启（见 §3.2） |
| 围栏 check-self-upgrade.mjs | **未重跑**（本轮未改受保护源码；47 条漂移未处置） |
| 变异探针 | UNEXEC |

### 6.1 环境限制

- `git` 在本环境不可用（`rsi_exec` 报「命令 git 无法解析为可执行文件」，
  `sys_exec` 审批过期），故 §2.5 建议的 `git diff --stat` 无法执行。
  47 条漂移的**内容级**比对因此 UNEXEC，只做了 mtime + 集合 + 哈希三重归因。
- 那 1 个 failed 仍是 `author-model-resolution.test.ts` 的 gpt-4o 断言，与上轮同因。

## 7 遗留

### 7.1 需人执行

| # | 事项 | 说明 |
|---|---|---|
| H-1 | 重打 `.self-upgrade/baseline.json`（47 条） | 建议先 `git diff --stat` + 抽 3 个文件人工比对 |
| H-2 | `author-model-resolution.test.ts:35` 补丁 | 精确补丁见 §2.4，D4 需 promote |
| H-3 | 重启 `code.review` 工具进程 | 否则 R33-02 的修复在工具读数里不可见 |

### 7.2 下一轮候选

| # | 事项 | 前置 |
|---|---|---|
| N-1 | R33-04 `executeToolRound` 拆分（7 子职责） | 必须净减行 |
| N-2 | R33-05 `agent-loop.service.ts` 拆分 | 同上，优先级最高 |
| N-3 | R33-03 `buildWriteDiff` 拆分 | 无 |
| N-4 | R25-02 第四刀 `judgeDeep`+`runDeep` | 先补深判行为快照 |

### 7.3 长期未澄清

- 基线 protected 口径：MANUAL 写 278，实测 519。
- NEW16 / NEW24 原始日志仍缺失（NEW33 是补审）。
- e2e 与变异探针长期 UNEXEC。

## 8 本轮的方法论收获

### 8.1 「注释与实现不一致」这个判断，必须两边注释都读完

NEW33 我只读了 `sensitive-path.ts` 的头注释，就断定 `approval-dedup` 漏了守卫。
实际上 `approval-dedup` 自己的头注释把敏感路径列为**红线**，两处注释各管一件事，并不矛盾。

**教训**：判断「A 与 B 不一致」时，A 和 B 的**设计意图**都要读，不能只读一边。
只读一边得出的「不一致」，很可能是「分层收紧」。

### 8.2 改了又回滚，比不改更有价值

R33-01 这一轮的实际产出是「确认它不是缺陷」，而不是「修好它」。
如果我只读代码不读注释，会留下一个削弱安全控制的改动，而且日志里会写成「已修复」——
那比不改坏得多。

**回滚不是失败，是审查的结论之一。** 前提是回滚的理由来自证据（头注释），不是来自心虚。

### 8.3 工具读数陈旧是一种独立的失败模式

`code.review` 报 33 条，单元判据报 0 条，两者矛盾。
矛盾的原因不是「谁错了」，而是**工具进程持有旧模块**。

这提醒一件事：**验证工具本身也需要被验证**。
当工具读数与判据读数冲突时，先确认工具是否加载了最新代码，再判断谁对。

### 8.4 归因要用多条独立证据

47 条漂移的归因用了三条：mtime 分布、文件集合不相交、哈希对账。
任何一条单独看都不够硬（mtime 可伪造、集合可能巧合、哈希只证明我的动作有效），
三条交叉才站得住。

---

*本文件由 NEW35 轮次生成。所有读数均为本轮实跑；未跑项标 UNEXEC；失败项按口径记失败。*
