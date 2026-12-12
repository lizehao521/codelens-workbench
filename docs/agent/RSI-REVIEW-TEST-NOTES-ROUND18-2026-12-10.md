# RSI 审查测试运行备注（第十八轮，2026-12-10）

> 对应审查轮次：客户端错误回显脱敏（`client/src/services/api-http.ts`）。
> 本轮 `code.review` 上游返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

## 1. 嵌套密钥与带引号文本（probe26）

- 目的：
  1. 旧 `redactSecrets` 的对象分支只在「键名命中 + 值为字符串」时打码；`{ apiKey: { value: 'sk-...' } }` 会递归到 `value`，键名不再命中 → 密钥原样保留；
  2. 旧文本正则要求键名后直接 `:`/`=`，遇到 `"apiKey":"sk-..."` 的引号或带空格的值就匹配失败；
  3. 修复后密钥字段的整棵对象/数组子树打码，文本正则兼容单/双引号与空格值；
  4. 同时不得误伤 `tokenCount`、`tokens` 等统计字段与非密钥业务字段。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe26.ts
  ```
- 预期：`probe26: 9/9 passed`，退出码 0。
- 实跑：PASS（9/9）。
- 覆盖：
  1. `apiKey: { value }` 整棵打码；
  2. `accessToken: { token }` 整棵打码；
  3. `tokenCount: 42` 不误伤；
  4. `tokens: { prompt, completion }` 不误伤；
  5. 嵌套 `authorization` 字符串仍打码；
  6. `{"apiKey":"sk-json-123"}` 文本打码；
  7. `apiKey = "sk spaced 123"` 带空格值打码；
  8. `token: 'tok-abc'` 单引号值打码；
  9. 普通业务字段完全不变。

> 旧实现失效属于静态可判定：文本正则 `\s*[:=]\s*\S+` 不匹配键名后的引号；对象分支的 `typeof v === 'string'` 排除了对象值。本轮未回退代码复跑旧分数，避免在 `client/src` 反复写入；probe26 为新增行为断言。

## 2. 回归与闸门

| 项 | 结果 |
| --- | --- |
| `client/tests/api-http-guard.test.ts` | PASS（4/4） |
| client `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；api-http 约 122 行） |
| `tmp/rsi-probe26.ts` | PASS（9/9） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe26.ts
cd client && node node_modules/vitest/vitest.mjs run tests/api-http-guard.test.ts --reporter=dot
cd client && node node_modules/typescript/bin/tsc --noEmit
cd server && node ../scripts/check-file-size.mjs
```

## 3. P3（记录，未改）

1. **驼峰前缀字段的对象值未整棵打码**
   - `SECRET_FIELD_RE` 的前缀只认 `_`/`-` 分隔（`access_token`、`access-token`）；
   - `{ myApiKey: { value: 'sk-...' } }` 的键名命中宽正则但字段级正则不匹配，会递归到 `value`；
   - 若要覆盖，建议“宽正则命中 + 值为对象 + 非 `tokens/tokenCount` 统计键 → 整棵打码”，需同步用例。

2. **文本替换后的 JSON 不再是合法 JSON**
   - 例如 `"apiKey":***REDACTED***` 丢掉了值的引号；
   - 该结果只用于 message/日志展示，不参与 `JSON.parse`，当前无影响；若未来要结构化处理，应保留引号。

3. **`apiKey` 值为数字/布尔时不打码**
   - 当前只对字符串与对象打码；真实密钥不会是数字，但字段完整性上不闭合。

## 4. UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- 真实服务端错误体（含嵌套密钥）经 `parseErrorResponse` 的端到端回显未构造；probe26 直接覆盖 `redactSecrets`。

## 5. 遗留（沿用）

- `file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` / `RSI_AUTHOR_MODEL` 漂移。
- `http-request` 兜底 errno 表（`ERR_UNESCAPED_CHARACTERS` 仍会落到 network+retryable）。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。
- MCP ASCII 工具名仍可能撞名（`get-issue` 与 `get issue`）。
- `mcp-config.store.patch` 未校验 `env`/`args`/`cwd` 形状。
- `ChannelRouter.getModelProbeStatus` 未接线（P3）。
- `redactSecrets` 驼峰前缀对象值、数字/布尔密钥字段（P3）。