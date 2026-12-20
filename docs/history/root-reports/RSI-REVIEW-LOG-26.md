# RSI 第二十六轮审查交付日志

> 日期：2026-12-10
> 范围：`fs.read` 的内存边界（`server/src/tools/builtin/fs-read.tool.ts`）。
> 对抗模式：`code.review` 上游本轮返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」；probe27 11/11 通过。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

---

## P1（先整文件读入再截断致 OOM，已修）

- 位置：`fs-read.tool.ts` 的 `handler`
- 发现：
  - 旧实现无条件 `await readFile(jail.absolutePath)`；
  - 之后才按 `maxBytes` 截断（默认 16KB，最大 10MB）；
  - 调用方只要 100 字节前缀，32MB / 1GB 的沙箱文件同样先完整进内存；
  - `maxBytes` 的“返回上限”在读取之后生效，挡不住 OOM；
  - base64 分支同样先整读再 `subarray`。
- 处置：
  ```ts
  async function readPrefix(absPath: string, size: number, length: number): Promise<Buffer> {
    const len = Math.min(size, length);
    const handle = await open(absPath, 'r');
    try {
      const buf = Buffer.allocUnsafe(len);
      const { bytesRead } = await handle.read(buf, 0, len, 0);
      return bytesRead === len ? buf : buf.subarray(0, bytesRead);
    } finally {
      await handle.close().catch(() => {});
    }
  }
  ```
  - 普通 utf8（无行窗口/keyword）、base64 只读最多 `maxBytes` 的前缀；
  - 小文件（`size <= maxBytes`）仍整读，保留精确 `lines.total`。
- 验证：probe27 的 `plain read returns bounded content`、`base64 returns bounded content` 通过；32MB 稀疏文件只返回有界内容 + 截断提示。

---

## P1（行窗口/keyword 无安全阈值，已修）

- 位置：`fs-read.tool.ts` 的 `mustReadFull` 分支
- 发现：
  - `lineStart/lineEnd/keyword` 需要真实行号坐标系，当前实现必须整文件读入；
  - 没有上限时，超大文件同样 OOM；
  - 这类参数由模型按需发起，不是可信输入。
- 处置：
  ```ts
  const MAX_FULL_READ_BYTES = 16 * 1024 * 1024;
  const mustReadFull = encoding === 'utf8'
    && (userRequestedLineStart || userRequestedLineEnd || userRequestedKeyword || stats.size <= maxBytes);
  if (mustReadFull && stats.size > MAX_FULL_READ_BYTES) {
    return {
      ok: false,
      summary: `文件过大（${stats.size} 字节），行窗口/keyword 读取会整文件载入内存`,
      error: {
        code: 'TOOL_TOO_LARGE',
        kind: 'invalid_args',
        message: `文件超过 ${MAX_FULL_READ_BYTES} 字节，无法安全建立行号坐标系；请改用无 lineStart/lineEnd/keyword 的前缀读取，或先缩小文件`,
        retryable: false,
      },
    };
  }
  ```
- 验证：probe27 的 `line window over cap rejected` 通过（`code === 'TOOL_TOO_LARGE'`）；旧实现不会走该分支，会整读后成功。

---

## P3（记录，未改）

1. **行窗口/keyword 超大文件直接拒绝，而非流式处理**
   - 上限 16MB；超过即 `TOOL_TOO_LARGE`；
   - 流式行计数 + 只保留窗口属独立改造；
   - 拒绝比 OOM 安全，但大日志用户需先缩小文件。

2. **前缀读取的 `lines.total` 为 `null`**
   - 无行窗口时只读前缀，无法得知真实总行数；
   - 契约允许 `null`，UI 需按“未知”展示。

3. **前缀可能截断多字节 UTF-8 字符**
   - `buffer.toString('utf8')` 在字节边界截断会产生替换字符；
   - 只发生在已标注截断时，不影响安全；可改 `StringDecoder` 保留残字节。

4. **两个阈值语义不同**
   - `maxBytes`：返回字节上限（默认 16KB，最大 10MB）；
   - `MAX_FULL_READ_BYTES`：整读安全阈值（16MB）；
   - 文档/工具说明需明确，否则用户会以为 `maxBytes` 也约束内存。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe27.ts`（32MB 稀疏文件） | PASS（11/11） |
| `server/tests/fs-read-default-doc.test.ts` | PASS（4/4） |
| `server/tests/behavior-fs.test.ts` | PASS（1/1） |
| `server/tests/self-upgrade/fs-read-observation.test.ts` | PASS（7/7） |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；fs-read 约 259 行） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe27.ts
cd server && node node_modules/vitest/vitest.mjs run tests/fs-read-default-doc.test.ts tests/behavior-fs.test.ts tests/self-upgrade/fs-read-observation.test.ts --reporter=dot
cd server && node node_modules/typescript/bin/tsc --noEmit
cd server && node ../scripts/check-file-size.mjs
```

probe27 覆盖：

1. 32MB 稀疏文件 + `maxBytes:100` 普通读取成功，返回内容有界且标注截断；
2. 普通读取 `lines.total === null`；
3. base64 + `maxBytes:100` 成功，有界且标注截断；
4. 行窗口请求 32MB 文件被拒绝，`TOOL_TOO_LARGE`；
5. 小文件行窗口仍返回正确内容与 `total=4`；
6. 小文件 keyword 仍返回 1 行；
7. 小文件普通读取仍保留 `total=4` 且未截断。

旧实现的内存占用无法从返回结构直接断言；本轮用「行窗口必须被拒绝」作为可执行反证：旧实现不会走到该分支，会整文件读入并成功。

---

## UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- 真实超大文件（>16MB 且含真实行窗口）在完整服务链路中的端到端读取未跑；probe27 直接调用工具 handler，用 32MB 稀疏文件覆盖分支。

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

- 修改：`server/src/tools/builtin/fs-read.tool.ts`
  - 新增 `MAX_FULL_READ_BYTES = 16MB`
  - 新增 `readPrefix`（`open` + 有界读）
  - `mustReadFull` 分支：行窗口/keyword 超限拒绝
  - utf8/base64 非完整读取只读前缀；`lines.total` 可为 `null`
  - 小文件仍整读，保留精确总行数
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND20-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe27.ts`（可删除）

采纳边界：`src/tools/` 属 D1 自动采纳面（`src/tools/`、`src/utils/`），可按 D1 流程；合并时仍需常规验证。