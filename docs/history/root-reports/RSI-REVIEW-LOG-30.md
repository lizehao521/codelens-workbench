# RSI 第三十轮审查交付日志

> 日期：2026-12-10
> 范围：`fs.write` 的 replace 分支（`server/src/tools/builtin/fs-write.tool.ts`）。
> 对抗模式：`code.review` 上游本轮返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」；probe31 7/7 通过。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

---

## P1（replace 整文件读入无上限致 OOM，已修）

- 位置：`fs-write.tool.ts` 的 replace 分支
- 发现：
  - 旧实现只检查 `targetExists`，随后直接：
    ```ts
    const original = await readFile(jail.absolutePath, 'utf8');
    ```
  - `MAX_CONTENT_CHARS = 2_000_000` 只约束**新内容**，不约束**原文件**；
  - 沙箱内 17MB/1GB 文件会在替换前先整文件进内存；
  - 与 `fs.read`、`artifact.service` 的“先整读再判大小”同因。
- 处置：
  ```ts
  /** replace 需要整文件读入 + 重写：超过该大小的文件直接拒绝，避免 OOM。 */
  const MAX_REPLACE_FILE_BYTES = 16 * 1024 * 1024;
  ...
  const targetStats = await stat(jail.absolutePath);
  if (targetStats.size > MAX_REPLACE_FILE_BYTES) {
    return {
      ok: false,
      summary: `文件过大（${targetStats.size} 字节），replace 会整文件读入内存`,
      error: {
        code: 'TOOL_TOO_LARGE',
        kind: 'invalid_args',
        message: `文件超过 ${MAX_REPLACE_FILE_BYTES} 字节，无法安全执行整文件替换；请改用更小的文件或分段操作`,
        suggestion: NEXT_ACTION.contentTooLarge,
      },
    };
  }
  const original = await readFile(jail.absolutePath, 'utf8');
  ```
  - 用 `stat` 先判大小，超限即返回，不读取文件；
  - `TOOL_TOO_LARGE` + `invalid_args` + `retryable=false`，调用方不会误重试。
- 验证：probe31 的 `large replace rejected`、`large replace code is TOOL_TOO_LARGE`、`large replace says too large` 通过。

---

## P2（空 oldText 在读文件后才拒绝，已修）

- 位置：同上
- 发现：
  - 旧顺序：
    1. `const original = await readFile(jail.absolutePath, 'utf8');`
    2. `if (oldText.length === 0) { ... }`
  - 明明注定失败的调用会先把整个文件读入内存；
  - 大文件叠加空 `oldText` 时，拒绝路径本身就可能 OOM；
  - `oldText === newText` 同样在读文件之后。
- 处置：把空值检查、相等检查移到 `readFile` 之前；大小检查紧随其后：
  ```ts
  if (oldText.length === 0) { return { ... TOOL_INVALID_ARGS ... }; }
  const targetStats = await stat(jail.absolutePath);
  if (targetStats.size > MAX_REPLACE_FILE_BYTES) { return { ... TOOL_TOO_LARGE ... }; }
  const original = await readFile(jail.absolutePath, 'utf8');
  ```
- 验证：probe31 的 `empty oldText rejected before size check`、`empty oldText message` 通过；`fs-replace-empty-oldtext` 3/3 PASS。

---

## P3（记录，未改）

1. **replace 对二进制文件不安全**
   - `readFile(..., 'utf8')` 会把非法字节替换成 U+FFFD，再写回会破坏原文件；
   - 当前没有二进制检测；
   - 可在读取前复用 `isBinaryFile` 拒绝，或用 `Buffer` 做字节级替换。

2. **字节上限与字符语义不完全对应**
   - `targetStats.size` 是字节，`content.length` 是 UTF-16 码元；
   - 中文/emoji 文件在 16MB 字节内可能超过 200 万字符；
   - 当前两个上限分别约束“原文件”和“新内容”，方向保守。

3. **没有流式 replace**
   - 修复只是加上限；恰好 16MB 的文件仍会整读 + 整写；
   - 若将来需要更大文件，需流式扫描/分块写，属独立设计。

4. **命中扫描仍是 O(n)**
   - `scanReplace` 已抽成纯函数并用行首偏移 + 二分；
   - 大文件下多次 `indexOf` 的常数仍高，但受 16MB 上限约束。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe31.ts`（17MB 稀疏文件） | PASS（7/7） |
| `server/tests/self-upgrade/fs-write-replace.test.ts` | PASS（8/8） |
| `server/tests/self-upgrade/fs-replace-match-count.test.ts` | PASS（6/6） |
| `server/tests/self-upgrade/fs-replace-empty-oldtext.test.ts` | PASS（3/3） |
| `server/tests/self-upgrade/fs-write-error-next-action.test.ts` | PASS（7/7） |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；fs-write 约 352 行，恰在存量豁免上限内） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe31.ts
cd server && node node_modules/vitest/vitest.mjs run \
  tests/self-upgrade/fs-write-replace.test.ts \
  tests/self-upgrade/fs-replace-match-count.test.ts \
  tests/self-upgrade/fs-replace-empty-oldtext.test.ts \
  tests/self-upgrade/fs-write-error-next-action.test.ts --reporter=dot
cd server && node node_modules/typescript/bin/tsc --noEmit
cd server && node ../scripts/check-file-size.mjs
```

probe31 覆盖：

1. 17MB 稀疏文件 + `oldText:'a'` → `ok=false`；
2. `error.code === 'TOOL_TOO_LARGE'`；
3. summary 含“文件过大”；
4. 同一大文件 + `oldText:''` → `TOOL_INVALID_ARGS`（空值检查先于大小检查，不读文件）；
5. 空 `oldText` 的 summary 含“oldText 不能为空”；
6. 小文件正常替换成功；
7. 写回内容为 `hello codelens`。

---

## UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- 真实 1GB 文件的内存峰值未测量；probe31 用 17MB 稀疏文件验证“超限即拒”的分支。
- 二进制文件 replace 的破坏行为未构造用例（静态走查）。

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

- 修改：`server/src/tools/builtin/fs-write.tool.ts`
  - 新增 `MAX_REPLACE_FILE_BYTES = 16MB`
  - replace 分支在读文件前 `stat` 判大小，超限返回 `TOOL_TOO_LARGE`
  - 空 `oldText`、`oldText === newText` 检查移到 `readFile` 之前
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND24-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe31.ts`（可删除）

采纳边界：`src/tools/` 属 D1 自动采纳面（`src/tools/`、`src/utils/`），可按 D1 流程；合并时仍需常规验证。