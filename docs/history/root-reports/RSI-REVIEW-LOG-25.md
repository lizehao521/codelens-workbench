# RSI 第二十五轮审查交付日志

> 日期：2026-12-10
> 范围：客户端脱敏的驼峰前缀与全类型字段（`client/src/services/api-http.ts`，承接第二十四轮 P3）。
> 对抗模式：`code.review` 上游本轮返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」；probe26 扩展到 13/13 通过。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

---

## P2（驼峰前缀密钥字段漏脱敏，已修）

- 位置：`api-http.ts` 的 `SECRET_FIELD_RE`
- 发现：
  - 第二十四轮字段级正则：`/^(?:.*[_-])?(...)$/i`
  - 前缀只允许 `_`/`-`（`access_token`、`access-token` 可命中）；
  - `{ myApiKey: { value: 'sk-...' } }`、`{ clientSecret: {...} }` 的键名以驼峰前缀结尾；
  - 字段级不命中后递归进入子对象，键名变成 `value`，宽正则也不再命中；
  - 密钥原样保留在错误回显里，`parseErrorResponse` 会带进 UI / 日志。
- 处置：
  ```ts
  const SECRET_FIELD_RE =
    /^.*(api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|authorization|credential|private[_-]?key)$/i;
  ```
  - `.*` 允许任意前缀，结尾锚定密钥后缀；
  - 同时不命中 `tokenCount`、`tokenCountText`、`tokens`（结尾不是密钥词）；
  - 删除原来只用于字符串分支的 `SECRET_KEY_RE`，字段判定统一到一条正则。
- 验证：probe26 的 `camel-prefix myApiKey object is fully redacted`、`camel-prefix clientSecret object is fully redacted` 通过。

---

## P2（数字/布尔型密钥字段不打码，已修）

- 位置：`api-http.ts` 的对象分支
- 发现：
  - 旧分支只处理 `typeof v === 'string'`；
  - 值为对象/数组时第二十四轮已补整棵打码；
  - 但 `{ numericSecret: 123 }`、布尔型密钥字段仍直接透出；
  - 字段完整性不闭合，且未来接口若用数字/布尔表示密钥状态会重新引入泄露面。
- 处置：
  ```ts
  if (SECRET_FIELD_RE.test(k)) out[k] = '***REDACTED***';
  else out[k] = redactSecrets(v);
  ```
  - 字段命中后不再区分类型：字符串、对象、数组、数字、布尔、null 统一替换；
  - 非密钥字段继续递归。
- 验证：probe26 的 `numeric secret field is redacted` 通过。

---

## P3（记录，未改）

1. **文本正则按子串匹配，可能过度打码**
   - `tokenCount=42` 含 `token` 子串，字符串文本会被替换；
   - 方向是过度保护，不影响安全，只损日志可读性；
   - 如需精化，可用 `\b`/字段边界匹配。

2. **替换后的 JSON 不是合法 JSON**
   - `"apiKey":***REDACTED***` 丢掉值引号；
   - 只用于 message/日志展示，不参与 `JSON.parse`；
   - 若未来结构化处理，应保留值引号或改用占位字符串。

3. **数组裸字符串不脱敏**
   - `["sk-..."]` 没有键名可判定为密钥；
   - 属字段级脱敏契约边界。

4. **`countCodeLines('a\n') === 2`**
   - 客户端展示层尾随换行多算一行，沿用记录。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe26.ts`（13 条脱敏断言） | PASS（13/13） |
| `client/tests/api-http-guard.test.ts` | PASS（4/4） |
| client `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；api-http 约 121 行） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe26.ts
cd client && node node_modules/vitest/vitest.mjs run tests/api-http-guard.test.ts --reporter=dot
cd client && node node_modules/typescript/bin/tsc --noEmit
cd server && node ../scripts/check-file-size.mjs
```

probe26 覆盖：

1. `apiKey: { value }` 整棵打码；
2. `accessToken: { token }` 整棵打码；
3. `myApiKey: { value }` 整棵打码（本轮新增）；
4. `clientSecret: { value }` 整棵打码（本轮新增）；
5. `numericSecret: 123` 打码（本轮新增）；
6. `tokenCount: 42` 不误伤；
7. `tokenCountText: '42'` 不误伤（本轮新增）；
8. `tokens: { prompt, completion }` 不误伤；
9. 嵌套 `authorization` 字符串仍打码；
10. `{"apiKey":"sk-json-123"}` 文本打码；
11. `apiKey = "sk spaced 123"` 打码；
12. `token: 'tok-abc'` 打码；
13. 普通业务字段不变。

上一版（第二十四轮）实现会在第 3、4、5 三条失败；本轮未回退源码复跑旧分数（避免在 `client/src` 反复写入），probe 为行为断言。

---

## UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- 真实服务端错误体（含驼峰密钥字段）经 `parseErrorResponse` 的端到端回显未构造；probe26 直接覆盖 `redactSecrets`。

---

## 遗留项（沿用，状态不变）

- `scripts/file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` / `RSI_AUTHOR_MODEL` 漂移。
- `http-request` 兜底 errno 表（`ERR_UNESCAPED_CHARACTERS` 仍会落到 network+retryable）。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。
- MCP ASCII 工具名仍可能撞名（`get-issue` 与 `get issue`）。
- `mcp-config.store.patch` 未校验 `env`/`args`/`cwd` 形状。
- `ChannelRouter.getModelProbeStatus` 未接线（P3）。
- `redactSecrets` 文本过度打码、数组裸字符串（P3）。

---

## 变更文件

- 修改：`client/src/services/api-http.ts`
  - `SECRET_FIELD_RE` 改为 `^.*(密钥后缀)$`，覆盖驼峰前缀
  - 删除 `SECRET_KEY_RE`，字段判定统一
  - 字段命中后全类型替换（字符串/对象/数组/数字/布尔/null）
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND19-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe26.ts`（可删除）

采纳边界：`client/src/services/` 不在 D1 自动采纳面（D1 仅 `client/src/components/`），合并时需人工 promote。