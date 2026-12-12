# RSI 审查测试运行备注（第二十一轮，2026-12-10）

> 对应审查轮次：fs.glob 深度截断信号与 walk 状态并发隔离
> （`server/src/tools/builtin/fs-glob.tool.ts`、`sandbox-walk.ts`、`code-search.tool.ts`）。
> 本轮 `code.review` 上游返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

## 1. fs.glob 必须显式暴露深度截断（probe28）

- 目的：
  1. `sandbox-walk.ts` 在触达 `HARD_DEPTH_LIMIT` 时置位 `depthTruncated`；
  2. `code-search.tool.ts` 读取该信号并写入 `data.depthTruncated`；
  3. `fs-glob.tool.ts` 既不重置也不读取，只按 `matches.length < total` 判定 `truncated`；
  4. 结果：glob 因深度上限少返回文件时，`truncated=false`、无提示，属静默丢弃；
  5. 修复后：fs.glob 使用本次调用局部的 `depthState`，`data.depthTruncated` 与 `data.truncated` 都反映深度截断，summary 追加“深度上限截断”。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe28.ts
  ```
- 预期：`probe28: 9/9 passed`，退出码 0。
- 实跑：PASS（9/9）。
- 覆盖：
  1. 70 层目录 + 最深文件，`**/*.txt` 命中 0 且 `depthTruncated=true`、`truncated=true`、summary 含“深度上限截断”；
  2. 同一目录 `*.txt` 命中 1，`depthTruncated=false`、`truncated=false`（非递归 pattern 不受深度信号影响）；
  3. 两次独立 walk：`maxDepth:1` 的 state 为 true，`maxDepth:0` 的 state 为 false，互不污染。

> 旧实现下第 1 组的 `depthTruncated` 字段不存在（`undefined`），`truncated` 为 false；第 3 组旧实现共用模块级 `depthTruncated`，后一次 walk 会覆盖前一次。探针为行为断言。

## 2. 模块级深度状态并发污染（probe28）

- 发现：
  - `sandbox-walk.ts` 用模块级 `let depthTruncated`；
  - `walkFiles` 开始时 `depthTruncated = false`，触达上限置 true；
  - `code-search` 在 walk 前 `resetDepthTruncation()`，walk 后 `wasDepthTruncated()`；
  - 两个工具（或两个会话）并发 walk 时，A 的截断状态会被 B 的 reset/置位覆盖，结果互相污染；
  - `fs.glob` 完全没读该状态，进一步放大了静默性。
- 处置：
  ```ts
  // sandbox-walk.ts
  depthState?: { truncated: boolean };
  const depthState = options.depthState ?? { truncated: false };
  depthState.truncated = false;
  ...
  depthState.truncated = true;
  ```
  - `code-search` 与 `fs.glob` 各自创建 `const depthState = { truncated: false }` 并传入；
  - 读取改为 `depthState.truncated`，不再依赖模块级 `wasDepthTruncated()`。
- 验证：probe28 第 3 组两个 state 独立；code-search/fs-glob 的类型检查与用例通过。

## 3. 回归与闸门

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe28.ts` | PASS（9/9） |
| `server/tests/behavior-fs.test.ts` | PASS（1/1） |
| `server/tests/fs-read-default-doc.test.ts` | PASS（4/4） |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；fs-glob 约 126 行、code-search 约 259 行、sandbox-walk 约 276 行） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe28.ts
cd server && node node_modules/vitest/vitest.mjs run tests/behavior-fs.test.ts tests/fs-read-default-doc.test.ts --reporter=dot
cd server && node node_modules/typescript/bin/tsc --noEmit
cd server && node ../scripts/check-file-size.mjs
```

## 4. P3（记录，未改）

1. **非递归 pattern 仍会遍历深层目录**
   - `*.txt` 只需要当前目录，但 `walkFiles` 仍递归到 HARD_DEPTH_LIMIT；
   - 深度信号已按 pattern 是否含 `/`、`**` 过滤，避免误报；
   - 真正的剪枝需要在 walker 内按 pattern 判断，属独立优化。

2. **`wasDepthTruncated()` / `resetDepthTruncation()` 成为遗留 API**
   - 迁移后 `code-search`/`fs.glob` 不再调用；
   - 模块级 `depthTruncated` 仍被 walk 写入，仅为兼容未迁移调用方；
   - 建议后续删除或在文档标记 deprecated。

3. **`fs.glob` 的 `data.truncated` 语义复合**
   - 现在同时表示“结果条数截断”与“深度截断”；
   - 已有独立 `depthTruncated` 字段，UI 可区分；若 API 契约要求单一语义，需拆分。

4. **`fs.glob` 无 maxDepth 入参**
   - 只能使用 HARD_DEPTH_LIMIT；用户无法主动限制深度；
   - 若需要，可暴露 `maxDepth`，但需与 `fs.list` 的契约对齐。

## 5. UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- 真实并发（两个工具同时 walk 大仓）未构造负载测试；probe28 用两个独立 state 验证隔离语义，未起并发任务。

## 6. 遗留（沿用）

- `file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` / `RSI_AUTHOR_MODEL` 漂移。
- `http-request` 兜底 errno 表（`ERR_UNESCAPED_CHARACTERS` 仍会落到 network+retryable）。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。
- MCP ASCII 工具名仍可能撞名（`get-issue` 与 `get issue`）。
- `mcp-config.store.patch` 未校验 `env`/`args`/`cwd` 形状。
- `ChannelRouter.getModelProbeStatus` 未接线（P3）。
- `redactSecrets` 文本过度打码、数组裸字符串（P3）。