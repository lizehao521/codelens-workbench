# RSI 审查测试运行备注（第二十轮，2026-12-10）

> 对应审查轮次：fs.read 前缀读取与超大文件内存边界
> （`server/src/tools/builtin/fs-read.tool.ts`）。
> 本轮 `code.review` 上游返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

## 1. 超大文件不得整读进内存（probe27）

- 目的：
  1. 旧实现无条件 `await readFile(jail.absolutePath)`，再按 `maxBytes` 截断；
  2. 一个 32MB（或更大）的沙箱文件，即使用户只请求 100 字节前缀，也会先整文件进内存，与 artifacts 的 P1 同因；
  3. base64 分支同样先整读再截断；
  4. 修复后：
     - `utf8` 普通读取、`base64` 读取只 `open + stat.size` 后读前缀（最多 `maxBytes`），不再载入整文件；
     - 行窗口/keyword 需要真实行号坐标系，仍在内存建坐标，但超过 `MAX_FULL_READ_BYTES`（16MB）直接拒绝，避免 OOM；
     - 小文件（`size <= maxBytes`）仍整读，保持 `lines.total` 精确。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe27.ts
  ```
- 预期：`probe27: 11/11 passed`，退出码 0。
- 实跑：PASS（11/11）。
- 覆盖：
  1. 32MB 稀疏文件 + `maxBytes:100` 普通读取成功，返回内容有界且标注截断；
  2. 普通读取 `lines.total === null`（前缀无法得知总行数）；
  3. base64 + `maxBytes:100` 成功，有界且标注截断；
  4. 行窗口请求 32MB 文件被拒绝，`code === 'TOOL_TOO_LARGE'`（旧实现会整读后成功）；
  5. 小文件行窗口仍返回正确内容与 `total=4`；
  6. 小文件 keyword 仍返回 1 行；
  7. 小文件普通读取仍保留 `total=4` 且未截断。

> 旧实现的内存占用无法从返回结构直接断言；本轮用「行窗口必须被拒绝」作为可执行反证：旧实现不会走到该分支，会整文件读入并成功。

## 2. 回归与闸门

| 项 | 结果 |
| --- | --- |
| `server/tests/fs-read-default-doc.test.ts` | PASS（4/4） |
| `server/tests/behavior-fs.test.ts` | PASS（1/1） |
| `server/tests/self-upgrade/fs-read-observation.test.ts` | PASS（7/7） |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；fs-read 约 259 行） |
| `tmp/rsi-probe27.ts` | PASS（11/11） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe27.ts
cd server && node node_modules/vitest/vitest.mjs run tests/fs-read-default-doc.test.ts tests/behavior-fs.test.ts tests/self-upgrade/fs-read-observation.test.ts --reporter=dot
cd server && node node_modules/typescript/bin/tsc --noEmit
cd server && node ../scripts/check-file-size.mjs
```

## 3. P3（记录，未改）

1. **行窗口/keyword 超大文件直接拒绝，而非流式处理**
   - 当前上限 16MB；超过即 `TOOL_TOO_LARGE`；
   - 真正的分段读取需要流式行计数 + 只保留窗口，属独立改造；
   - 拒绝比 OOM 安全，但大日志用户需先缩小文件。

2. **前缀读取的 `lines.total` 为 `null`**
   - 无行窗口时只读前缀，无法知道真实总行数；
   - 契约上 `lines.total` 已允许 `null`，UI 需按“未知”展示。

3. **前缀可能截断多字节 UTF-8 字符**
   - `buffer.toString('utf8')` 在字节边界截断时会产生替换字符；
   - 只在截断提示已存在时发生，不影响安全；可改为按 `StringDecoder` 保留残字节。

4. **`maxBytes` 上限 10MB 与 `MAX_FULL_READ_BYTES` 16MB 两个阈值**
   - 前者是返回字节上限，后者是整读安全阈值；
   - 普通读取最多读 `maxBytes`，行窗口最多整读 16MB，二者语义不同，文档需明确。

## 4. UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- 真实超大文件（>16MB 且含真实行窗口）在完整服务链路的端到端读取未跑；probe27 直接调用工具 handler，用 32MB 稀疏文件覆盖分支。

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