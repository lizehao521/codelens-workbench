# 双向代码审查引擎（逻辑 ↔ 质量）

> 位置：`scripts/review/`（唯一实现，零新增依赖：直接复用 `server/node_modules/typescript` 的 AST）
> 入口：`scripts/review/cross-review.mjs`
> 基线：`scripts/review/review-baseline.json`（棘轮，只允许下降）

## 1. 为什么是「双向」

| 方向 | 视角 | 回答的问题 | 规则数 |
|---|---|---|---|
| **A. logic → quality** | 用**逻辑正确性**审查代码质量 | 这段代码有没有「看起来能跑、边界必错」的写法？ | 18 条（`rules/logic-to-quality.mjs`） |
| **B. quality → logic** | 用**质量度量**反推逻辑风险 | 这段代码的结构是否已经复杂到「读不对、测不全、改不起」？ | 11 条 + 循环依赖分析 1 项（`rules/quality-to-logic.mjs`） |
| **C. cross（交叉热点）** | 同一函数同时命中 A 与 B | 逻辑缺陷信号与质量风险叠在同一处 → 升级 P1，优先人工复核 | 1 条（`cross-review.mjs` 聚合） |

传统 linter 只有单向（规则匹配）；传统复杂度工具也只有单向（度量）。本引擎把两者在同一份
AST 上求交集：**一个圈复杂度 53、又含空 catch/循环 await 的 handler，比两个分散的低风险信号危险得多**——
它就是交叉热点（`X2L-cross-hotspot`）。

## 2. 方向 A：逻辑 → 质量（18 条）

| 规则 ID | 级别 | 说明 | 典型修法 |
|---|---|---|---|
| `L2Q-nan-compare` | P0 | 与 `NaN` 直接比较（恒 false） | `Number.isNaN(x)` |
| `L2Q-bad-typeof` | P0 | `typeof` 比较值拼写错误（如 `'strng'`、`'Number'`） | 修正为 8 个合法字符串之一 |
| `L2Q-assign-in-condition` | P0 | `if (a = b)` 条件里赋值 | 改成 `===`，赋值移到条件外 |
| `L2Q-empty-catch` | P1 | catch 体无语句（吞异常） | 记录/重抛/显式错误态；若属 best-effort，写清理由注释 |
| `L2Q-self-compare` | P1 | 同一表达式与自身比较（恒真） | 修改变量名/删除死分支 |
| `L2Q-new-promise-async` | P1 | `new Promise(async ...)` executor | 拆掉 async，或在内部正确 resolve/reject |
| `L2Q-eqeqeq` | P2 | 非 null 惯用法的 `==` / `!=` | 改 `===` / `!==` |
| `L2Q-await-in-loop` | P2 | 循环体内 `await` | 独立请求改 `Promise.all`；确需串行则保持并注释 |
| `L2Q-sort-no-comparator` | P2 | `.sort()` 未传比较器 | 数字数组传 `(a,b)=>a-b`；字符串排序显式化 |
| `L2Q-reduce-no-initial` | P2 | `reduce` 未给初始值 | 传初始值（尤其可能为空的数组） |
| `L2Q-regex-global-test` | P2 | 带 `g`/`y` 的正则直接 `.test()` | 去掉 `g`/`y`，或每次重置 `lastIndex` |
| `L2Q-throw-string` | P2 | `throw 'str'` / 字面量 | `throw new Error(...)` |
| `L2Q-for-in-no-hasown` | P2 | `for...in` 未过滤原型链 | `Object.hasOwn` 或 `Object.keys` |
| `L2Q-foreach-async` | P2 | `forEach(async ...)` 悬空 Promise | `for...of` + await，或 `Promise.all(map)` |
| `L2Q-promise-catch-swallow` | P2 | `.catch(() => {})` / `() => null` 吞错 | 记录/上报；仅清理类可保留并注释 |
| `L2Q-async-without-await` | P3 | `async` 函数体内无 `await` | 去掉多余 `async`，或补上真正等待 |
| `L2Q-parseint-no-radix` | P3 | `parseInt(x)` 未指定进制 | `parseInt(x, 10)` |
| `L2Q-todo-debt` | P3 | 源码中的 TODO/FIXME/HACK | 建 issue 或写明阻塞条件 |

## 3. 方向 B：质量 → 逻辑（11 条 + 循环依赖）

阈值集中在 `THRESHOLDS`（可调，调完必须重跑基线更新）：

| 度量 | 阈值 |
|---|---|
| 圈复杂度（`HIGH_CYCLOMATIC`） | ≥ 16 |
| 嵌套深度（`DEEP_NESTING`） | > 4 |
| 函数行数（`LONG_FUNCTION`） | > 90 |
| 参数个数（`MANY_PARAMS`） | ≥ 6 |
| 布尔链长度（`BOOLEAN_CHAIN`） | ≥ 6 |
| 超长行（`LONG_LINE`） | > 220 字符 |
| 重复块滑窗 | 3 语句 / ≥ 100 字符 |

| 规则 ID | 级别 | 说明 |
|---|---|---|
| `Q2L-high-cyclomatic` | P2 | 圈复杂度过高：分支组合爆炸、单测覆盖不全 |
| `Q2L-any-escape` | P2 | `any` 类型逃逸：类型系统失明的逻辑盲区 |
| `Q2L-ts-directive` | P2 | `@ts-ignore` / `@ts-expect-error` 压制编译器 |
| `Q2L-import-cycle` | P2 | 相对 import 循环依赖（`import type` / `isTypeOnly` 已排除，避免类型循环误报） |
| `Q2L-deep-nesting` | P3 | 嵌套深度 > 4 |
| `Q2L-long-function` | P3 | 函数 > 90 行 |
| `Q2L-many-params` | P3 | 参数 ≥ 6 |
| `Q2L-non-null-assertion` | P3 | `x!` 隐藏 null/undefined 分支 |
| `Q2L-dead-top-level` | P3 | 顶层声明未被引用且未导出（死代码） |
| `Q2L-boolean-chain` | P3 | 布尔链 ≥ 6 项 |
| `Q2L-duplicate-block` | P3 | 文件内重复语句块 |
| `Q2L-long-line` | P3 | 超长单行 |

## 4. 交叉热点（`X2L-cross-hotspot`，P1）

- 以「文件 + 函数（起始行）」为键，聚合 A/B 两个方向的命中；
- 同一函数两侧都命中 → 升为 P1，按 `分数 = 圈复杂度×20 + 逻辑侧条数×权重 + 质量侧条数×权重` 排序；
- 报告输出 Top 20；CI 全量模式下纳入棘轮基线，PR 模式下新出现的交叉热点直接阻断。

## 5. 严重级与门禁语义

| 级别 | 含义 | 默认门禁 |
|---|---|---|
| P0 | 确定逻辑错误（恒假条件、条件赋值等） | 阻断 |
| P1 | 高置信缺陷 / 交叉热点 | 阻断 |
| P2 | 需人工确认（可能是设计意图） | 记录，不阻断 |
| P3 | 提示 / 质量债 | 记录，不阻断 |

两种运行模式（`cross-review.mjs --gate`）：

1. **PR 增量模式**（`--changed --base origin/${{ github.base_ref }}`）
   - `git diff --unified=0 base...HEAD` 得到每个文件的变更行号区间；
   - 只报告**落在变更行**上的发现（历史存量不打扰本次 PR）；
   - 与基线无关：命中 ≥ 门禁级别（默认 `P0,P1`）即 exit 1。
2. **全量 + 基线棘轮模式**（无 `--changed`，main push / 夜间全量）
   - 扫描 `server/src`、`client/src`、`desktop/main.cjs`、`desktop/lib` 共 595 个文件；
   - 按 `规则 × 文件` 计数与 `scripts/review/review-baseline.json` 比对；
   - 任一计数**上涨**或出现基线中没有的文件/规则 → 新增回归，exit 1；
   - 计数下降 → 允许通过；想固化下降成果，人工执行 `--update-baseline` 并提交基线 diff。

退出码：`0` 通过；`1` 门禁失败；`2` 用法/环境错误（如未安装 server 依赖）。
`--fail-on P0` 可临时收紧/放宽门禁级别。

## 6. 本地使用

```bash
# 前置：审查引擎复用 server 的 typescript（根目录无 package.json）
npm ci --prefix server

# 全量审查 + 三份报告 + 门禁
node scripts/review/cross-review.mjs \
  --md review-report/cross-review.md \
  --json review-report/cross-review.json \
  --sarif review-report/cross-review.sarif \
  --gate

# PR 增量（只报变更行；base 默认 origin/main，也可用 GITHUB_BASE_REF）
node scripts/review/cross-review.mjs --changed --base origin/main --gate --md review-report/pr.md

# 只看摘要（Top N）
node scripts/review/cross-review.mjs --top 30

# 人工刷新基线（仅当确认下降是有意为之，随 PR 提交基线文件）
node scripts/review/cross-review.mjs --update-baseline
```

产物：

- `review-report/cross-review.md`：人读报告（总览、规则命中排行、交叉热点 Top 20、明细）；
- `review-report/cross-review.json`：机读（`schema/commit/mode/summary/hotspots/findings`，供看板/趋势）；
- `review-report/cross-review.sarif`：SARIF 2.1.0（`runs[0].tool.driver.name = codelens-cross-review`），
  可被 GitHub code scanning / IDE / 其他 SARIF 消费方读取。

## 7. CI 集成

- `ci.yml` → `static` job：PR 走 `--changed --base origin/${{ github.base_ref }} --gate`；main/手动走全量 `--gate`；
  上传 `cross-review.sarif`（`continue-on-error`，私有仓库无 code scanning 时不影响门禁）与 `review-report/` artifact；
- `nightly.yml` → `deep-review` job：每日全量 `--gate` + SARIF；
- 基线文件与源码同库版本化：任何「想让门禁变绿」的改动都必须显式改基线并在 PR diff 里可见。

## 8. 扩展规则

新增一条规则只需在对应 `RULES` 数组追加对象：

```js
{
  id: 'L2Q-xxx',
  severity: 'P2',        // P0 | P1 | P2 | P3
  title: '一句话名称',
  why: '为什么这是问题（会进入报告）',
  fix: '建议修法',
  check(ctx) {
    // ctx: { file, relPath, sf, code, lines, nodes, functions, ts, getMetrics(fn) }
    // 返回 [{ line, column?, symbol?, evidence?, message? }]
    return [];
  },
}
```

约束：

- 规则必须**纯函数、无 I/O**；命中位置给行号（1-based），便于 PR 增量过滤；
- 严重级要克制：只有「确定错误」才给 P0，误报会稀释门禁；
- 新增/调整规则后：`--update-baseline` 重锚基线 → 重跑 `--gate` → 相关单测/验收套件全绿再提交。
