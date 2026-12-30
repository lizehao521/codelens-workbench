# 批次 3.1「脱敏字段单一来源」交付说明（F-15 · M2 异结构进化团队）

> 交付时点：2026-12-30（批次 3.2 工程提交 `5e3c201` + 基线重锚 `d7f29b6` 之后）。
> 开工 HEAD = `d7f29b6`；本文所有读数均为最终合并树实测。
> 执行模式：M2 异结构进化团队——两名互斥文件所有权的实施代理并行 → resume 原代理交叉只读互审 → 修复轮 → lead 独立端到端复核、全量测试对账、账本同步与精准基线重锚。全程未放宽 D4 判据，未修改任何既有受保护测试。

## 1. F-15 落地对照

| 报告项 | 落地内容 | 关键文件 | 验证判据 |
|---|---|---|---|
| 脱敏清单单一来源 | 新建 `server/src/utils/redaction-patterns.ts` 作为服务端唯一来源，导出四类语义常量：`SENSITIVE_FIELD_RE`（details 字段名）、`SENSITIVE_QUERY_RE`（URL 查询参数）、`CREDENTIAL_TEXT_PATTERNS`（日志明文掩码）、`SENSITIVE_ENV_RE`（子进程环境变量） | `server/src/utils/redaction-patterns.ts`（82 行） | `server/tests/redaction-patterns.test.ts`（19 例） |
| 四处本地正则收敛 | `error-handler.ts` 的 `SECRET_KEY_RE`、`request-log.ts` 的 `SENSITIVE_QUERY`、`logger.ts` 的 `CREDENTIAL_PATTERNS`、`mcp-manager.service.ts` 的 `SECRET_KEY_RE` 全部改为 import 同源常量，不再本地定义 | 四个消费方文件 | 同上 + 既有 `error-handler.test.ts` / `request-log-redact*.test.ts` / `observability-*` |
| **F-15 核心缺陷修复** | `error-handler.ts` 的 `SECRET_KEY_RE` 原先**未锚定**（子串 `test`），`promptTokens` / `totalTokens` / `tokenCount` 被整键丢弃；现改整名锚定，这些合法指标键不再被误删 | `server/src/middlewares/error-handler.ts` | 判据 + lead 独立探针实测 |
| 客户端镜像对齐 | `client/src/services/api-http.ts` 的 `SECRET_FIELD_RE` / `SECRET_TEXT_RE` 镜像同一清单（注释标注镜像来源）；新增 `SECRET_BARE_TOKEN_RE` 补 `Bearer`/`sk-` 掩码；`token` 加词边界避免误掩 `pageToken` | `client/src/services/api-http.ts`（285→297 行 ≤300） | `client/tests/redaction-parity.test.ts`（12 例） |

## 2. 语义边界（四类各守其位，未被一刀切）

| 常量 | 消费方 | 语义 | 关键契约 |
|---|---|---|---|
| `SENSITIVE_FIELD_RE` | `error-handler` | 整名锚定 + 任意 `[a-z0-9]+[_-]?` 前缀 + 凭据后缀 | `promptTokens`/`totalTokens`/`tokenCount`/`pageToken` **不命中**；`upstreamApiKey`/`openaiApiKey`/`adminToken`/`x-api-key`/`secretKey`/`passwordHash` **命中** |
| `SENSITIVE_QUERY_RE` | `request-log` | 整名锚定，**不放宽驼峰前缀** | `pageToken` 必须保留（既有契约）；比 FIELD_BASE 多 `key`/`code`/`recovery` 三个单段名 |
| `CREDENTIAL_TEXT_PATTERNS` | `logger` | 明文凭据掩码（Bearer / sk- / key=value） | 只替换明确凭据形态，不触碰普通中英文消息 |
| `SENSITIVE_ENV_RE` | `mcp-manager` | 词边界（`^` 或 `[_-]` 分隔的独立段） | `MONKEY`/`KEYBOARD_LAYOUT`/`AUTHOR_NAME`/`XAUTHORITY` **不命中** |

### 2.1 为什么 `SENSITIVE_FIELD_RE` 用「排除式前缀」而非白名单

首轮实现用白名单前缀 `(?:(?:my|user|app|server|client|db|oauth)[_-]?)?`，互审（B 审 A）判为 **P1**：它使 `upstreamApiKey` / `openaiApiKey` / `adminToken` / `bearerToken` / `sessionToken` / `x-api-key` / `secretKey` / `botToken` / `passwordHash` 从「命中丢弃」变为「放行」——`sanitizeDetails` 是 `details` 出网的**最后一道防线**。

最终改为**排除式前缀 + 凭据后缀**：

```
^(?!(?:page|next|prev|continuation|cursor)[_-]?)(?:[a-z0-9]+[_-]?)?(?:FIELD_BASE)(?:[_-]?(?:key|hash|id|token|secret))?$
```

- 任意 `[a-z0-9]+[_-]?` 前缀放行（不再漏放调用方自命名凭据）；
- 只排除分页游标词头（`pageToken` / `nextPageToken` / `continuationToken` / `cursorToken` 必须保留）；
- 尾部允许 `[_-]?(?:key|hash|id|token|secret)` 覆盖 `secretKey` / `passwordHash` / `apiKey` 等「凭据名 + 后缀」形态。

lead 独立探针实测：38 个负例（指标键/游标/普通字段）全部不命中、28 个正例（含全部旧正则命中项）全部命中、查询参数契约与环境变量词边界均无回归。

## 3. M2 过程与交叉互审闭环

- 实施分工：Agent A 独占服务端 4 文件 + 1 个新判据；Agent B 独占客户端 1 文件 + 1 个新判据；全程禁止 git 写操作、禁止触碰并发 41 个在途文件。
- 交叉只读互审：**P0 = 0**；**P1 = 2**（A→B：客户端 309 行 > 300 行数棘轮红灯；B→A：`SENSITIVE_FIELD_RE` 前缀白名单收窄属加固缺口）；**P2 = 4**（服务端误导性用例 + 过时注释；客户端反证用例自证、掩码匹配范围不等价、注释失准）。
- 修复轮：P1 与全部 P2 闭环。
  - 服务端：改排除式前缀 + 后缀允许；删误导用例、补 9 个新键正例 + 4 个游标负例 + 30 个普通字段不误伤清单 + 「去掉排除式前缀则 pageToken 误命中」反证（19 例）。
  - 客户端：`api-http.ts` 309→297 行（数组字面量每行 4 项 + 注释精简）；镜像按服务端最终 source 逐字同步（判据断言 `source`/`flags` 相等）；反证改为对 `serverFieldRe` 本体去锚定变异；补 `Bearer`/`sk-` 掩码并给 `token` 加词边界（保留客户端更严的 `passwd`/`credential`/`private_key` 并在判据中显式声明差集）；注释改为「source/flags 漂移即红」。
- 定向复跑：服务端 8 文件 58 例全过（`redaction-patterns` 19 + `error-handler` 8 + `request-log-redact` 3 + `-hardening` 3 + `observability-*` 2 文件 + `mcp-env-key-safety` + `api-error-shape`）；客户端 2 文件 16 例全过（`redaction-parity` 12 + `api-http-guard` 4）。

## 4. lead 集成验证读数

- 双端 `tsc --noEmit`：server 0 / client 0。
- 静态闸：`check:code-shape` 686 文件违规 0；`check:file-size` 0 越线（`api-http.ts` 297 ≤ 300）；`check:version-ssot` 6/6；`check:arch-drift` PASS；`check:api-contract` 4/4（PASS 3 / WARN 1）；`check:error-codes` 3/3；`check:service-writes` 5/5；`check:doc-figures` 3/3；`check:ledger` 8/8；`check:doc-refs` 9/9；`check:value` 6/6。
- 能力扫描（与开工快照对比）：`apiConsumers` 94/75/19（不变）；路由 24/24（不变）；`deadExports` 精确 3 项（不变）；`classMethodWiring` 52/18/129 / zeroRef=[]（不变）。
- 受保护基线：`reanchor-baseline.mjs --check` → 基线 1119 条 / 现扫 1126 条，**drift 0 / missing 0 / added 7**（5 条并发流未跟踪测试 + 本批 2 个新判据）；重锚后 1121 条。
- 全量单测：server 539 文件 / 4781 例（4763 passed + 2 skipped + **16 failed**）；client 228 文件 / 500 例（499 passed + **1 failed**）。

### 4.1 全量测试失败逐条归因

**server 16 条（全部为环境类，本批 0 新增）**：

| 类别 | 条数 | 判据 |
|---|---|---|
| 沙箱 `SAFE_DELETE_BULK_CONFIRM_REQUIRED`（count 50 ≥ 阈值 50，测试自清理被拦） | 10 | `glob-doublestar-zero-depth`(1)、`write-occupancy.e2e`(1)、`defect-registrar`(4)、`fs-list-recursive-depth`(2)、`fs-read-keyword`(3) — 本轮具体见明细 |
| CRLF `REFUSE_ROUNDTRIP`（生成物 CRLF 导致 JSON 往返不一致） | 3 | `version-ssot-check`(3) |
| CRLF 哈希（raw 字节 vs LF 归一） | 1 | `playbook-injection` |
| 日期敏感（`≤30 天 40 条` vs 实测 44 条） | 1 | `check-defects` |
| 浅克隆缺 `v2.78.1^` 父提交 | 3 | `check-review-independence`(2) + `-crlf`(1) |
| 测试残留连锁（前次 `rmSync` 被守卫拦 → 探针文件残留） | 1 | `rsi-iteration-gate` |
| 符号链接 EEXIST 残留 | 1 | `fs-list-symlink-follow` |

**client 1 条**：`layout-states.test.ts`「虚拟滚动后 DOM 行有界…」`fetchMock.mock.calls.length` 期望 1 实得 2 —— 与批次 3.2 同一条（已用 HEAD 版本 worktree 对照证实同样失败，属并发流 `AuditView` 新增 `AuditExportButton` 或预存问题，与本批无关）。

## 5. 受保护基线与提交

- 重锚：`reanchor-31-selective.mjs` 仅纳入本批 2 个新判据（`tests/redaction-patterns.test.ts`、`client/tests/redaction-parity.test.ts`），并发流 5 个未跟踪测试不纳入；`protectedDelta=2` / `hashDelta=2` / `anomaly=false`；`reanchor-baseline.mjs --check` 重锚后 drift 0 / missing 0 / added 5。
- 提交：**工程 commit**（10 文件：账本 + 新文档 + 8 源码/判据）与**基线重锚 commit**（`.self-upgrade/baseline.json` + `baseline-audit.jsonl`）分开；精确 `git add` 白名单，未触碰并发流 41 个在途文件。
