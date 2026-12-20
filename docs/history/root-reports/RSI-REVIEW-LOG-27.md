# RSI 第二十七轮审查交付日志

> 日期：2026-12-10
> 范围：目录遍历的深度截断信号与并发状态隔离
> （`server/src/tools/builtin/fs-glob.tool.ts`、`sandbox-walk.ts`、`code-search.tool.ts`）。
> 对抗模式：`code.review` 上游本轮返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」；probe28 9/9 通过。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

---

## P2（fs.glob 深度截断静默丢弃，已修）

- 位置：`fs-glob.tool.ts` 的遍历返回
- 发现：
  - `sandbox-walk.ts` 在触达 `HARD_DEPTH_LIMIT`（64）时置位 `depthTruncated`，注释明确“调用方可通过 `wasDepthTruncated()` 得知结果可能不完整，不会静默丢弃”；
  - `code-search.tool.ts` 读取该信号并写入 `data.depthTruncated`；
  - `fs-glob.tool.ts` 既不 `resetDepthTruncation()` 也不 `wasDepthTruncated()`，只按 `matches.length < total` 判定 `truncated`；
  - 结果：glob 因深度上限少返回文件时，`truncated=false`、无提示，调用方以为结果完整；
  - 70 层目录 + 最深文件的 `**/*.txt` 在旧实现返回 `total=0`、`truncated=false`、无 `depthTruncated` 字段。
- 处置：
  ```ts
  const depthState = { truncated: false };
  ...
  for await (const result of walkFiles(jail.absolutePath, ctx.sandboxRoot, { depthState })) { ... }
  const depthTruncated = (pattern.includes('**') || pattern.includes('/')) && depthState.truncated;
  return {
    ...
    summary: `glob "${pattern}" 命中 ${total} 个文件${matches.length < total ? `，返回前 ${matches.length} 个` : ''}${depthTruncated ? '，深度上限截断' : ''}`,
    data: { matches, total, truncated: matches.length < total || depthTruncated, depthTruncated },
  };
  ```
  - 非递归 pattern（`*.txt`）不会被更深目录影响，避免误报；
  - `**`/含 `/` 的 pattern 才把 depthState 计入 `truncated`。
- 验证：probe28 的 `deep glob reports depth truncation`、`deep glob marks truncated`、`deep glob summary mentions truncation` 通过；`shallow glob depth flag false` 通过。

---

## P2（walkFiles 模块级状态并发污染，已修）

- 位置：`sandbox-walk.ts` 的 `let depthTruncated`
- 发现：
  - `walkFiles` 开始时 `depthTruncated = false`，触达上限置 `true`；
  - `code-search` 在 walk 前 `resetDepthTruncation()`，walk 后 `wasDepthTruncated()`；
  - 模块级变量被所有并发 walk 共享：
    - A 开始 → 置 false；
    - B 开始 → 再置 false；
    - A 触顶 → true；
    - B 结束读取 → 得到 A 的 true（误报），或 B 重置后 A 读取 → 得到 false（漏报）；
  - 两个工具/两个会话并发遍历大仓时结果互相污染。
- 处置：
  ```ts
  depthState?: { truncated: boolean };
  ...
  const depthState = options.depthState ?? { truncated: false };
  depthState.truncated = false;
  ...
  depthState.truncated = true;
  ```
  - `code-search` 与 `fs.glob` 各自创建 `const depthState = { truncated: false }` 并传入；
  - 读取改为 `depthState.truncated`，不再依赖模块级 `wasDepthTruncated()`。
- 验证：probe28 的 `walk state A truncated`（true）与 `walk state B not truncated`（false）通过；两次 walk 状态互不影响。

---

## P3（记录，未改）

1. **非递归 pattern 仍会遍历深层目录**
   - `*.txt` 只需要当前目录，`walkFiles` 仍递归到 `HARD_DEPTH_LIMIT`；
   - 深度信号已按 pattern 是否含 `/`、`**` 过滤，避免误报；
   - 真正剪枝需在 walker 内按 pattern 判断，属独立优化。

2. **`wasDepthTruncated()` / `resetDepthTruncation()` 成为遗留 API**
   - 迁移后 `code-search`/`fs.glob` 不再调用；
   - 模块级 `depthTruncated` 仍被 walk 写入，仅为兼容未迁移调用方；
   - 建议后续删除或在文档标记 deprecated。

3. **`fs.glob` 的 `data.truncated` 语义复合**
   - 现在同时表示“结果条数截断”与“深度截断”；
   - 已有独立 `depthTruncated` 字段，UI 可区分；若 API 契约要求单一语义，需拆分。

4. **`fs.glob` 无 maxDepth 入参**
   - 只能使用 `HARD_DEPTH_LIMIT`；用户无法主动限制深度；
   - 若需要，可暴露 `maxDepth`，但需与 `fs.list` 的契约对齐。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe28.ts`（70 层目录 + 独立 state） | PASS（9/9） |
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

probe28 覆盖：

1. 70 层目录 + 最深文件，`**/*.txt` 命中 0 且 `depthTruncated=true`、`truncated=true`、summary 含“深度上限截断”；
2. 同目录 `*.txt` 命中 1，`depthTruncated=false`、`truncated=false`；
3. 两次独立 walk：`maxDepth:1` 的 state 为 true，`maxDepth:0` 的 state 为 false。

旧实现下第 1 组的 `depthTruncated` 字段为 `undefined`，`truncated` 为 false；第 3 组旧实现共用模块级 `depthTruncated`，后一次 walk 会覆盖前一次。probe28 为行为断言。

---

## UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- 真实并发（两个工具同时 walk 大仓）未构造负载测试；probe28 用两个独立 state 验证隔离语义，未起并发任务。
- `fs.glob` 在 64 层以上真实深仓的端到端性能未测；probe28 只验证 70 层小树。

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

- 修改：`server/src/tools/builtin/sandbox-walk.ts`
  - 新增 `depthState` 选项
  - 每次 walk 重置/置位局部 state，同时保留模块级变量兼容旧调用方
- 修改：`server/src/tools/builtin/fs-glob.tool.ts`
  - 传入局部 `depthState`
  - 返回 `depthTruncated`，`truncated` 与 summary 反映深度截断
  - 非递归 pattern 过滤深度信号
- 修改：`server/src/tools/builtin/code-search.tool.ts`
  - 改用局部 `depthState`，移除 `resetDepthTruncation()`/`wasDepthTruncated()` 调用
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND21-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe28.ts`（可删除）

采纳边界：`src/tools/` 属 D1 自动采纳面（`src/tools/`、`src/utils/`），可按 D1 流程；合并时仍需常规验证。