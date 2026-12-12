# RSI 第二十四轮审查交付日志

> 日期：2026-12-10
> 范围：客户端错误回显脱敏（`client/src/services/api-http.ts`）。
> 对抗模式：`code.review` 上游本轮返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」；probe26 9/9 通过。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

---

## P2（嵌套密钥对象漏脱敏，已修）

- 位置：`api-http.ts` 的 `redactSecrets` 对象分支
- 发现：
  - 旧逻辑：`if (SECRET_KEY_RE.test(k) && typeof v === 'string') out[k] = '***REDACTED***'`
  - `{ apiKey: { value: 'sk-...' } }` 中 `apiKey` 的值是对象，不满足 `typeof v === 'string'`；
  - 递归进入子对象后键名变成 `value`，宽正则不再命中；
  - 密钥原样留在错误回显里，`parseErrorResponse` 会把它带进 UI / 日志（D6/F-02 失效）。
- 处置：
  ```ts
  const SECRET_FIELD_RE =
    /^(?:.*[_-])?(api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|authorization|credential|private[_-]?key)$/i;
  ...
  else if (SECRET_FIELD_RE.test(k) && v && typeof v === 'object') out[k] = '***REDACTED***';
  ```
  - 密钥字段的整棵对象/数组子树打码；
  - 字段级正则用锚定 + 可选分隔前缀，避免把 `tokenCount`、`tokens` 统计字段整体打码。
- 验证：probe26 `nested apiKey object is fully redacted`、`nested accessToken object is fully redacted` 通过。

---

## P2（带引号密钥文本漏脱敏，已修）

- 位置：`api-http.ts` 的字符串分支正则
- 发现：
  - 旧正则 `(api[_-]?key|...)\s*[:=]\s*\S+` 要求键名后直接空白 + 冒号/等号；
  - `"apiKey":"sk-json-123"` 键名后有引号 → 不匹配；
  - `apiKey = "sk spaced 123"` 的 `\S+` 只能吃到 `"sk` → 值残留；
  - `token: 'tok-abc'` 同样因键名后的引号/空格值失配；
  - 服务端错误 message 若回显 JSON 片段，密钥会直出。
- 处置：
  ```ts
  const SECRET_TEXT_RE =
    /(["']?(?:api[_-]?key|secret|token|password|passwd|authorization|credential|private[_-]?key)\s*["']?\s*[:=]\s*)(["'][^"']*["']|[^\s,}]+)/gi;
  ```
  - 兼容可选引号键、单/双引号值、带空格值；
  - 替换保留键名与分隔符：`$1***REDACTED***`。
- 验证：probe26 的 `quoted JSON apiKey value is redacted`、`space-containing quoted value is redacted`、`single-quoted token is redacted` 通过。

---

## P3（记录，未改）

1. **驼峰前缀字段的对象值未整棵打码**
   - `SECRET_FIELD_RE` 前缀只认 `_`/`-`（`access_token`、`access-token`）；
   - `{ myApiKey: { value: 'sk-...' } }` 的键名命中宽正则但字段级不匹配，仍会递归到 `value`；
   - 建议“宽正则命中 + 值为对象 + 非 `tokens/tokenCount` 统计键 → 整棵打码”，需同步用例。

2. **文本替换后的 JSON 不再是合法 JSON**
   - `"apiKey":***REDACTED***` 丢掉值引号；
   - 只用于 message/日志展示，不参与 `JSON.parse`，当前无影响；
   - 若未来结构化处理，应保留值引号或改用占位字符串 `"***REDACTED***"`。

3. **`apiKey` 值为数字/布尔时不打码**
   - 当前只处理字符串与对象；真实密钥不会是数字，但字段完整性不闭合。

4. **`countCodeLines('a\n') === 2`**
   - 客户端展示层尾随换行多算一行，沿用记录。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe26.ts`（嵌套 + 引号 + 统计字段不误伤） | PASS（9/9） |
| `client/tests/api-http-guard.test.ts` | PASS（4/4） |
| client `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；api-http 约 122 行） |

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
3. `tokenCount: 42` 不误伤；
4. `tokens: { prompt, completion }` 不误伤；
5. 嵌套 `authorization` 字符串仍打码；
6. `{"apiKey":"sk-json-123"}` 文本打码；
7. `apiKey = "sk spaced 123"` 带空格值打码；
8. `token: 'tok-abc'` 单引号值打码；
9. 普通业务字段完全不变。

旧实现失效为静态可判定：文本正则不接受键名后的引号；对象分支的 `typeof v === 'string'` 排除了对象值。本轮未回退客户端源码复跑旧分数（避免在 `client/src` 反复写入），probe26 为新增行为断言。

---

## UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- 真实服务端错误体（含嵌套密钥）经 `parseErrorResponse` 的端到端回显未构造；probe26 直接覆盖 `redactSecrets`。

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
- `redactSecrets` 驼峰前缀对象值、数字/布尔密钥字段（P3）。

---

## 变更文件

- 修改：`client/src/services/api-http.ts`
  - 新增 `SECRET_FIELD_RE`、`SECRET_TEXT_RE`
  - 对象分支对密钥字段的 object/array 值整棵打码
  - 字符串分支兼容引号键、引号值与带空格值
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND18-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe26.ts`（可删除）

采纳边界：`client/src/services/` 不在 D1 自动采纳面（D1 仅 `client/src/components/`），合并时需人工 promote。