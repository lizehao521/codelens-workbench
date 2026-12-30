# 批次 3.3：遗留清理与类型逃逸（F-16）

> 起点 HEAD：`6a1c8df`（基线 3.1 重锚）
> 模式：M2 异结构进化团队（双代理互斥文件所有权并行 → 交叉只读互审 → 修复轮 → lead 独立复核 → 精准重锚 → 工程/基线两笔提交）

## 1. 范围与依据

对应 `deliverables/fullstack-code-assessment-2026-12-29.md` §5 批次 3.3 / F-16：

- 清理 `any`、深链 import、`.bak` 存量；
- `CSP` / `localStorage` 凭证（`dt_` 设备令牌）按威胁模型评估改 `sessionStorage` / HttpOnly Cookie（若要跨标签页仍需 localStorage，则至少配严格 CSP + 缩短有效期）。

## 2. 服务端：4 处 `any` 精确收窄

`server/src` 非测试代码 `any` 清零（仅 `config/env.ts:358` 注释文本含 "any" 一词）。

| 文件 | 原写法 | 收窄方案 | 行为一致性 |
|---|---|---|---|
| `server/src/controllers/rsi.controller.ts:92` | `catch (e: any)` | `catch (e)` + `Error` / `typeof message === 'string'` 收窄，否则回落 `'rsi overview failed'` | try 块只调 `buildRsiOverview(db)` 与 `res.json`，实际只会抛 `Error`；非 string message（如 `{message:5}`）有意收严，已有判据钉住 |
| `server/src/services/rsi/ledger-migrate.ts:46` | `let parsed: any;` | `unknown` + `isAnchorRecord` 类型守卫 | 19 组差分 0 差异（含 `null`/原始值/数组/`__proto__` 载荷/空白行）；`JSON.parse` 失败分支与键序未变 |
| `server/src/services/rsi/rsi-overview.service.ts:47,50,51,110,111,143` | `verdicts: any[]`、`latest: any`、`latestStructured: any`、`Map<number, any[]>`、`db.all<any>`、`Record<string, any[]>` | 本地 `OverviewVerdictRow` / `OverviewJudgeRunRow` + `readField` 安全读取 | 216 组差分 0 差异（含 `JSON.stringify` 与 `Object.keys` 键序）；SQL 逐字节未变（`db.all<T>` 仅类型泛型）；7 个顶层键与 verdict 行键序不变 |
| `server/src/tools/builtin/test-run.tool.ts:217,220` | `let report: any;` | `VitestJsonReport \| null`（使 `report?.testResults` 可选链合法） | 298 行 ≤300；`JSON.parse` 返回 null 时的防护保留 |

## 3. 客户端：统一出口与深链收敛

### 3.1 `client/src/services/api.ts` 导出面

```ts
export { ApiError, get, send } from './api-http';
export * from './api-network';
export * from './api-rsi-product';
// ...其余 12 个域文件
```

- 覆盖全部 15 个 `api-*.ts` 域文件（此前缺 `api-rsi-product` 与 `api-network`）；
- 170 个导出名 0 重复，`get`/`send` 仅 `api-http.ts` 声明，`api.ts` 未 `export *` `api-http`，`NetworkError` 只经 `api-network` 单路；
- `api-network` 15 个符号业务层零消费，再导出仅为 F-16 全覆盖判据（不产生 `deadExport`：`NetworkError` prodExt=4）。

### 3.2 8 处深链 import 收敛（仅改路径）

| 文件 | 原深链 | 改后 |
|---|---|---|
| `components/kernel/EvolutionProductCoverage.tsx:8` | `services/api-rsi-product` | `services/api` |
| `components/product/SandboxGrantBar.tsx:13` | `services/api-http` | `services/api` |
| `components/product/ToolCapabilityMap.tsx:5` | `services/api-tools` | `services/api` |
| `components/ui/data-display/EChartTrend.tsx:10` | `services/api-judge` | `services/api` |
| `hooks/useChartData.ts:6` | `services/api-judge` | `services/api` |
| `hooks/useModelMarket.ts:7` | `services/api-http` | `services/api` |
| `lib/judge-trend.ts:11` | `services/api-judge` | `services/api` |
| `stores/serverSessionStore.ts:16` | `services/api-http` | 并入既有 `services/api` import |

### 3.3 `MonacoEditor.tsx` 3 处 `any`

- `onKeyDown` 回调参数 `e: any` → `unknown`（本文件不订阅键盘事件）；
- `handleEditorMount` 删除未用的 `_monacoInstance` 参数并同步调用点；
- `handleEditorDidMount` 的 `_monacoInstance: any` → `unknown`；
- 与 `@monaco-editor/react` `OnMount` 逆变兼容，`tsc` 0 error；挂载/销毁逻辑未变。

## 4. `.bak` 存量清理

清理前 68 个 `.bak`（按目录：`.self-upgrade` 48、根 7、`server` 6、`docs/review` 4、`server/data` 2、`server/scratch` 1）：

- 67 个被 git 忽略（`.gitignore:178-181` 规则）→ 直接删除，不改变 git 状态；
- 1 个被 git 跟踪孤儿 `server/scratch/debris-model-detector.service.ts.bak2`（无对应正式源码、全仓零代码引用、不在受保护基线）→ 删除并纳入工程提交；
- 历史文档对 `.bak` 的引用均为记录性描述，无脚本或测试读取这些文件。

## 5. CSP / localStorage 凭证威胁模型评估

| 项 | 现状 | 结论 |
|---|---|---|
| CSP | `server/src/app.ts:68-77` `CSP_DIRECTIVES`：`default-src`/`script-src`/`connect-src` 均 `'self'`，ECharts 已本地化到 `/vendor/echarts.min.js`，不放行任何外部 CDN | 已满足「严格 CSP」要求；供应链攻击面为零，无需放宽 |
| 管理员令牌 | `client/src/services/admin-token.ts`：`sessionStorage` + 模块内存兜底，注释明确「用后即弃、不进 localStorage」 | 已符合更严口径，无需改动 |
| `dt_` 设备令牌 | `client/src/lib/device-store.ts` 存于 `localStorage`（`codelens.sessionTokens.v1`），会话本体在服务端 SQLite；有 `isTokenMap` 形状守卫防投毒白屏 | 跨标签页会话归属为功能刚需，改 HttpOnly Cookie 需服务端会话绑定改造（超 F-16 范围）；在严格同源 CSP 下维持现状，并保留删除会话时清理对应令牌映射的机制 |

## 6. 判据与 M2 互审闭环

### 新判据
- `server/tests/any-cleanup.test.ts`（278 行 / 15 例）：畸形 verdict（`{}`、`data:null`、类型错、原始值/数组）不崩、输出字段集合与键序不变、ledger 三条路径、controller catch 六组抛出物（含 `{message:5}` 回落固定文案）；测试内不使用 `as any`。
- `client/tests/api-export-surface.test.ts`（123 行 / 4 例）：递归扫全 `client/src`（仅豁免 `services` 与 `tests`），正则覆盖 `from`、动态 `import()`/模板串、裸 `import '...'`、`.ts` 后缀；断言 `api.ts` 再导出全部 `api-*.ts` 与 `get`/`send`/`ApiError`；含反证自检用例。

### 互审结果
- 首轮交叉只读互审：**P0=0 / P1=0 / P2=8**（服务端 4、客户端 4）
- 修复轮逐条闭环：
  - 服务端：catch 注释精确化、补 `{message:5}` 断言、`readField` 注释精确化、`report: VitestJsonReport | null`、清除测试注释中 `as any` 字面量；
  - 客户端：判据扫描范围扩至全 `client/src`、正则放宽覆盖三种漏判写法、补测试目录豁免理由、`api.ts` 补 `api-network` 注释。

## 7. 验证与失败归因

- 双端 `tsc --noEmit` = 0；
- `check-code-shape.mjs` 686 文件 / 215 基线 / 违规 0；`check-file-size.mjs` 1793 文件 / 0 越线；
- `ledger:scan`：服务端死导出 3、类方法零引用 0、客户端零引用 8 均与 HEAD 一致；HTTP 端点 74/94（HEAD 74/93，多出的 1 条未引用端点 `POST /api/v1/sandbox-grants/:id/decision` 来自并发流，非本批）；
- 定向回归：server `any-cleanup` 15/15、`rsi-*` + `test-run.smoke` 12 文件 121/121；client `api-export-surface` 4/4、API 相关 33/33；
- 全量测试见交付汇报（失败均为预存环境类与并发流）。

## 8. 提交说明

- 工程 commit：17 条精确白名单（15 改 + 1 删 `.bak2` + 2 新判据，其中账本与文档另计）；
- 基线 commit：精准 `attribution=human` 重锚，仅纳入本批 2 个新判据，并发流在途测试未触碰；
- 工作树其余条目全部为并发流在途文件，严禁 `git add -A`。
