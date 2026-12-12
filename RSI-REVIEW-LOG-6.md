# RSI 全量代码审查日志 · 第 6 轮（RSI-REVIEW-LOG-6）

> 执行模式：Rsi 自我递归对抗审查（本轮 = 安全闸边界补漏 + 六维复测）。
> 前序产出：`RSI-REVIEW-LOG.md`、`-2`、`-3`、`-4`、`-5`。
> 本文件只追加本轮，不覆盖前轮。时间：2026-12-09（会话本地）。
> 纪律：分阶段；只读扫描不改源码；发现即落盘；真 tsc 不代打；未执行标 UNEXEC。

## 阶段 0：审查口径与工具链

| 项 | 内容 |
|---|---|
| 对抗式入口 | `code_review`（多维 + adversarial 多智能体验证）→ 上轮 HTTP 503（CodeArts `APIG.0602` 凭据过期），本轮未重试，沿用降级 |
| 替代管线 | 仓库自带确定性六维检查器（`server/dist/services/code-review/dimension-checkers/`）+ 自建 `node` 扫描器 |
| 六维定义 | 语法正确性 / 类型安全 / 代码风格 / 安全模式 / 死代码 / 圈复杂度 |
| 扫描范围 | `server/src` + `client/src`（递归，跳过 `node_modules/dist/.git/coverage`） |
| 本轮复测读数 | **516 文件 / 1294 条**（语法 0；其余为风格/安全/复杂度/死代码，含结构性误报） |
| 证据留存 | `tmp/round2-sixdim.txt`、`tmp/probe-sensitive.mjs`、`tmp/grep2.mjs` |
| 工具口径坑 | `code_search` 把含大量中文注释的 `.ts` 误判为 binary（1018/1546 文件被跳过），本轮取证改用自建 `readFileSync(utf8)` 扫描器 |

## 阶段 1：P0 安全修复（sensitive-path.ts）

### 1.1 缺陷机制

`isSensitivePath` 对目录级敏感段（`SENSITIVE_SEGMENTS`）**只比对路径末段**（`segs[segs.length - 1]`）。
后果：目录名敏感、文件名普通的凭证路径全部漏判——

| 路径 | 修复前 | 修复后 |
|---|---|---|
| `~/.aws/config` | `false`（漏） | `true` |
| `~/.ssh/config` | `false`（漏） | `true` |
| `~/.docker/config.json` | `false`（漏） | `true` |
| `~/.kube/config` | `false`（漏） | `true` |
| `~/.ssh/id_rsa` | `true`（靠末段 `id_rsa` 命中，属侥幸） | `true` |

影响面（该函数的消费点）：`services/tools/security-gateway.ts`、`services/tools/sandbox-permission.ts`、`services/tools/sandbox-grant.service.ts`、`services/tools/call-resolver.ts`、`services/agent/approval-dedup.service.ts`。
即：**已授权目录（allowDirs/sandbox_grants）内的敏感目录，其普通文件名子项可被读写**——违反「授权 ≠ 交出秘密」的既有设计。

### 1.2 修法

把末段比对改为**任一段**比对，其余规则逐字保留：

```ts
const segs = pathSegments(absPath);
const base = segs[segs.length - 1] ?? '';
// 目录级敏感段：出现在路径**任一段**即命中。
if (segs.some((seg) => SENSITIVE_SEGMENTS.has(seg))) return true;
if (SENSITIVE_BASENAMES.has(base)) return true;
if (base.startsWith('.env.')) return true;
if (SENSITIVE_EXT.test(base)) return true;
// SENSITIVE_SEQUENCES（AppData/Local/Microsoft/... 等多段组合）继续保留为互补规则
```

层级关系说明（避免误读为「新增了 SENSITIVE_SEQUENCES/BASENAMES」）：

- `SENSITIVE_SEGMENTS`（本轮改动点）：目录名级，任一段命中即拒（`.ssh/.aws/.gnupg/.kube/.docker/credentials/...`）；
- `SENSITIVE_BASENAMES`（未改）：文件名级（`.env/.npmrc/id_rsa/...`）；
- `SENSITIVE_SEQUENCES`（未改）：多段连续组合（`appdata/local/microsoft/credentials` 等），作为跨平台浏览器/云配置的兜底；
- `SENSITIVE_EXT`（未改）：扩展名级（`.pem/.key/.p12/.kdbx/...`）。

### 1.3 副作用声明（设计意图，非缺陷）

目录名恰为 `credentials`、`keyrings` 的普通项目目录也会被拒。这是黑名单的既定语义：授权只允许在该目录「干活」，不允许把该目录当凭证中转。

### 1.4 边界探针（`node tmp/probe-sensitive.mjs`，导入 `server/dist` 产物）

10/10 PASS，`bad=0`：

| 路径 | 期望 | 实测 |
|---|---|---|
| `C:/Users/a/.aws/config` | true | true |
| `C:/Users/a/.ssh/config` | true | true |
| `C:/Users/a/.docker/config.json` | true | true |
| `C:/Users/a/.kube/config` | true | true |
| `C:/ws/src/main.ts` | false | false |
| `C:/ws/.env.local` | true | true |
| `C:/Users/a/Documents/config.json` | false | false |
| `.../Google/Chrome/User Data/Default/History` | true | true |
| `/home/u/proj/credentials/keys.txt` | true | true |
| `/home/u/proj/docs/credentials.md` | false | false |

## 阶段 2：P1 待修清单（JSON.parse 无保护）

**口径**：六维扫描 `json-parse` 命中 **141 处**（`server/src` + `client/src`）。以下为逐条可核验的代表位置（`tmp/grep2.mjs "JSON\.parse\(" server/src`），共同特征：解析 DB 列/请求体/上游流，**无 `try/catch` 或兜底值**，脏数据直接抛 500。

| # | 位置 | 解析对象 | 风险 |
|---|---|---|---|
| 1 | `server/src/config/scheduler-config.ts:81` | `row.config_json`（DB） | 启动/调度期抛错 |
| 2 | `server/src/repositories/policy.repository.ts:53` | `row.policy_json`（DB） | 策略接口 500 |
| 3 | `server/src/repositories/policy.repository.ts:61` | `row.policy_json`（DB） | 同上 |
| 4 | `server/src/repositories/provider-model.repository.ts:95` | `r.capabilities_json`（DB） | 模型列表 500 |
| 5 | `server/src/repositories/provider-model.repository.ts:158` | `row.detail`（DB） | 同上 |
| 6 | `server/src/repositories/sandbox-permission.repository.ts:21` | `row.config_json`（DB） | 权限读 500 |
| 7 | `server/src/controllers/policy.controller.ts:71` | `row.policyJson`（DB） | 接口 500 |
| 8 | `server/src/controllers/providers.controller.ts:22` | 请求体 `raw` | 400/500 边界不清 |
| 9 | `server/src/controllers/plugins.controller.ts:126` | 请求体 `raw` | 同上 |
| 10 | `server/src/providers/rate-limit.ts:78` | 状态文件 `json` | 文件损坏即 500 |
| 11 | `server/src/services/agent/agent-loop.service.ts:1195` | `target.args_json`（DB） | 主循环中断 |
| 12 | `server/src/services/agent/approval.service.ts:243` | `toolCall.args_json`（上游） | 审批流中断 |
| 13 | `server/src/services/agent/channel-router.service.ts:71` | `row.tool_choice_values_json` | 路由 500 |
| 14 | `server/src/services/agent/context-manager.service.ts:54` | `row.tool_calls_json` | 上下文 500 |
| 15 | `server/src/services/agent/react-parser.ts:112/142/207/242` | 模型输出分片 | 解析器抛错未收口 |
| 16 | `server/src/services/agent/review.service.ts:46` | 切片内容 | 同上 |
| 17 | `server/src/providers/openai-compatible.adapter.ts:158/303` | SSE 分片 | 流中断 |
| 18 | `server/src/providers/tool-call-normalizer.ts:102` | 上游参数 | 归一化失败 |
| 19 | `server/src/controllers/rsi.controller.ts:201` | ledger 行 | 账本页 500 |
| 20 | `server/src/controllers/sessions.controller.ts:53` | 会话列 | 接口 500 |

未修原因：跨 `repositories/controllers/services/providers` 四层，改动涉及错误契约与响应码（D2/D3），需人批后按「仓储层统一收敛到 `safeParseJson(raw, fallback)`」单独立项；不建议在本轮逐点打补丁。

## 阶段 3：P1 误报记录（不修，需调整规则边界）

| 维度 | 数量 | 形态 | 判定 |
|---|---|---|---|
| 安全模式 | 63 条「阻塞」 | 命中 `services/tools/sensitive-path.ts` 的敏感段**定义表**本身；`config/env.ts` 的设计内 `.env` 引用；`security-pattern.checker.ts` 源码中 `eval()` 的正则字面量 | 结构性误报（FP） |
| 安全模式（本轮新增） | 少量 | 修复后 `.aws/.docker` 等字符串字面量会更多命中检查器 | 同上，预期内 |
| 代码风格 | 971 条「建议」（server 640 / client 331） | `!` 非空断言、`any`、`console.*` 为主 | 可接受噪音 |
| 圈复杂度 | —— | 阈值 10 未区分领域合理性 | 需人工裁定拆分边界 |

治理建议：`security-pattern` 增加「定义表文件白名单」与「`.env` 仅在与用户输入拼接时告警」两条规则；改动会变更安全阈值，须人工确认后单独提交。

## 阶段 4：P2 遗留（可维护性）

| 维度 | 数量 | 热点 |
|---|---|---|
| 圈复杂度 | server 149 / client 40（>10） | `client/src/components/agent/RsiDashboardModal.tsx:439` `SuiteSection`=32；`AuditView.tsx:88`=23；`JudgePanelModal.tsx:187`=22 |
| 死代码 | 64 条（server 375 文件，20 个 >400 行文件因预算跳过） | 未使用导入/变量/函数；`export { x }` 形式导出不被识别 → 少量假阳性 |

建议：先修 `dead-code.checker` 的导出识别（消除 FP），再批量清理；复杂度热点逐函数拆分并补前端行为测试。

## 阶段 5：验证证据

### 5.1 类型

| 核验面 | 命令 | 结果 |
|---|---|---|
| server | `type_check(root=server)` → `tsc --noEmit` | **exit 0，0 错误** |
| dist 重建 | `node node_modules/typescript/lib/tsc.js -p .`（cwd=`server`） | **exit 0，14.8s** |

### 5.2 回归套件（`test_run`，root=`server`）

| 套件 | 覆盖点 | 结果 |
|---|---|---|
| `tests/sandbox-attack.test.ts` | 原有 `.ssh/id_rsa`/`*.pem`/浏览器数据/普通源码判定面 | **5/5** |
| `tests/code-review/security-pattern.checker.test.ts` | `isSensitivePath` 语义变化不破坏规则命中面 | **4/4** |
| `tests/security-gateway.test.ts` | allowDirs + 敏感路径仍拒绝（端到端） | **10/10** |
| `tmp/probe-sensitive.mjs` | 新增 4 类漏判 + 6 类不误伤 | **10/10，bad=0** |

结论：回归全绿，无功能性回退。

### 5.3 备注

`test_run` 只接受 `tests/` 下 `.test.ts`；共置用例 `src/services/tools/security-gateway.test.ts` 无法直接跑（invalid_args），已用 `tests/security-gateway.test.ts` 覆盖同一网关逻辑。

## 阶段 6：未完成项与风险

1. **P1 `JSON.parse`（141 处）** — 未修，需人批（阶段 2 清单）。
2. **P1 检查器误报治理** — 未修，需调整安全阈值规则。
3. **P2 圈复杂度 189 处 / 死代码 64 条** — 未修，需独立迭代。
4. **对抗式多智能体审查** — UNEXEC（上游 503），以确定性管线 + 真实测试替代。

回滚指引：如出现敏感路径相关的行为回归，回滚 `server/src/services/tools/sensitive-path.ts` 至末段比对版本（`SENSITIVE_SEGMENTS.has(base)`），并重跑阶段 5 的四个套件。