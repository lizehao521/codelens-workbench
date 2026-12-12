# RSI 审查测试运行备注（第十九轮，2026-12-10）

> 对应审查轮次：客户端脱敏的驼峰前缀与全类型字段
> （`client/src/services/api-http.ts`，承接第十八轮 P3）。
> 本轮 `code.review` 上游返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

## 1. 驼峰前缀与数字型密钥字段（probe26 扩展）

- 目的：
  1. 第十八轮的 `SECRET_FIELD_RE = /^(?:.*[_-])?(...)$/` 只允许 `_`/`-` 前缀；`{ myApiKey: { value: 'sk-...' } }`、`{ clientSecret: {...} }` 的键名以驼峰前缀结尾，字段级不命中，递归后仍漏；
  2. 旧分支只对 `typeof v === 'string'` 打码，`{ numericSecret: 123 }` 也不打码；
  3. 修复后字段级正则用 `^.*(密钥后缀)$`（锚定结尾）覆盖任意驼峰前缀，同时不命中 `tokenCount`/`tokens`；
  4. 字段命中后不再区分类型，统一替换。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe26.ts
  ```
- 预期：`probe26: 13/13 passed`，退出码 0。
- 实跑：PASS（13/13）。
- 覆盖新增/保留：
  1. `apiKey: { value }` 整棵打码；
  2. `accessToken: { token }` 整棵打码；
  3. `myApiKey: { value }` 整棵打码（新增）；
  4. `clientSecret: { value }` 整棵打码（新增）；
  5. `numericSecret: 123` 打码（新增）；
  6. `tokenCount: 42` 不误伤；
  7. `tokenCountText: '42'` 不误伤（新增：字段级正则锚定结尾）；
  8. `tokens: { prompt, completion }` 不误伤；
  9. 嵌套 `authorization` 字符串仍打码；
  10. `{"apiKey":"sk-json-123"}` 文本打码；
  11. `apiKey = "sk spaced 123"` 打码；
  12. `token: 'tok-abc'` 打码；
  13. 普通业务字段不变。

> 上一版（第十八轮）实现会在 3、4、5 三条失败；本轮未回退源码复跑旧分数，避免在 `client/src` 反复写入，probe 为行为断言。

## 2. 回归与闸门

| 项 | 结果 |
| --- | --- |
| `client/tests/api-http-guard.test.ts` | PASS（4/4） |
| client `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；api-http 约 121 行） |
| `tmp/rsi-probe26.ts` | PASS（13/13） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe26.ts
cd client && node node_modules/vitest/vitest.mjs run tests/api-http-guard.test.ts --reporter=dot
cd client && node node_modules/typescript/bin/tsc --noEmit
cd server && node ../scripts/check-file-size.mjs
```

## 3. P3（记录，未改）

1. **文本正则仍按子串匹配，可能过度打码**
   - `tokenCount=42` 含 `token` 子串，字符串文本会被替换；
   - 统计字段本身并非密钥，过打码只影响日志可读性，不影响安全方向。

2. **替换后的 JSON 不是合法 JSON**
   - `"apiKey":***REDACTED***` 丢掉值引号；
   - 只用于 message/日志展示，不参与解析。

3. **数组元素无键名**
   - 数组中裸字符串（如 `["sk-..."]`）不会被打码；
   - 只有带键名的字段才能判定为密钥，属契约边界。

## 4. UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- 真实服务端错误体（含驼峰密钥字段）经 `parseErrorResponse` 的端到端回显未构造；probe26 直接覆盖 `redactSecrets`。

## 5. 遗留（沿用）

- `file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` / `RSI_AUTHOR_MODEL` 漂移。
- `http-request` 兜底 errno 表（`ERR_UNESCAPED_CHARACTERS` 仍会落到 network+retryable）。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。
- MCP ASCII 工具名仍可能撞名（`get-issue` 与 `get issue`）。
- `mcp-config.store.patch` 未校验 `env`/`args`/`cwd` 形状。
- `ChannelRouter.getModelProbeStatus` 未接线（P3）。
- `redactSecrets` 文本过度打码、数组裸字符串（P3）。