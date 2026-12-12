# RSI 审查测试运行备注（第二十六轮，2026-12-10）

> 对应审查轮次：悬空符号链接与写出沙箱
> （`server/src/tools/builtin/path-jail.ts`）。
> 本轮 `code.review` 上游返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

## 1. 悬空软链绕过 forWrite 的祖先分支（probe33）

- 目的：
  1. `forWrite` 在叶子不存在时，会 `realpath` 最近的已存在祖先再拼回剩余段；
  2. 悬空软链的叶子 `exists` 语义依赖平台：
     - POSIX `access` 跟随链接 → 目标不存在 → `false` → 走祖先分支，realTarget 仍是沙箱内链接路径；
     - 随后 `writeFile`/`appendFile` 跟随链接，在沙箱外创建目标；
     - Windows `access` 对悬空链接返回 `true` → `realpath` 抛 ENOENT → handler 直接抛穿（500），不是优雅拒绝；
  3. 修复：`exists` 为 true 后 `realpath` 失败一律返回 `PATH_TRAVERSAL`（“路径是悬空符号链接”），不再进入祖先分支，也不再抛穿。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe33.ts
  ```
- 预期：`probe33: 5/5 passed`，退出码 0。
- 实跑：PASS（5/5）。
- 覆盖：
  1. 沙箱内 `dangling.txt -> ../outside/escaped.txt`（目标不存在）；
  2. `fs.write create` 必须失败；
  3. 失败码必须是 `TOOL_SECURITY_DENIED`（path-jail 的 `PATH_TRAVERSAL` 由工具层映射）；
  4. 沙箱外 `escaped.txt` 不得被创建；
  5. 普通 `create` 仍成功。
- 修复前在本机实测：handler 抛 `ENOENT ... realpath`（Windows `access` 为 true 的路径），probe 未完成；POSIX 的“写出沙箱”为静态可达路径，未在 POSIX 主机实跑。
- 证据边界：probe33 是行为回归；平台差异已分别说明。

## 2. 同步/异步两条路径都修

- `resolveInSandbox`：`existsSync` 后 `realpathSync` 包 try/catch。
- `resolveInSandboxAsync`：`fs.exists` 后 `fs.realpath` 包 try/catch。
- 两处均返回 `{ ok:false, code:'PATH_TRAVERSAL', message:'路径是悬空符号链接，无法解析真实目标' }`。
- 行数：`path-jail.ts` 354 行（≤357 上限；压缩了原有注释，未改语义）。

## 3. 回归与闸门

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe33.ts` | PASS（5/5） |
| `server/tests/path-jail.test.ts` | PASS（12/12） |
| `server/tests/self-upgrade/path-jail-dotdot-prefix-false-reject.test.ts` | PASS（5/5） |
| `server/tests/sandbox-attack.test.ts` | PASS（5/5） |
| `server/tests/self-upgrade/fs-write-replace.test.ts` | PASS（8/8） |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；path-jail 约 353 行） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe33.ts
cd server && node node_modules/vitest/vitest.mjs run \
  tests/path-jail.test.ts tests/sandbox-attack.test.ts \
  tests/self-upgrade/path-jail-dotdot-prefix-false-reject.test.ts \
  tests/self-upgrade/fs-write-replace.test.ts --reporter=dot
cd server && node node_modules/typescript/bin/tsc --noEmit
cd server && node ../scripts/check-file-size.mjs
```

## 4. P3（记录，未改）

1. **仍然存在 TOCTOU**
   - path-jail 解析通过后，`fs-write` 再 `writeFile/appendFile`；
   - 并发的沙箱内进程可以在两步之间把叶子替换成悬空软链；
   - 完全收紧需要 `open(..., O_NOFOLLOW)` 或 `lstat` 后再打开并校验 inode；
   - 当前威胁模型假设工具调用期间没有外部写者。

2. **指向沙箱内部的软链仍允许写入**
   - `realpath` 落到沙箱内，`writeScope` 也按解析后的路径判定；
   - 语义上不是逃逸，但“写软链会改目标文件”可能出乎调用方预期；
   - 可考虑写入类操作一律拒绝软链（本轮尝试过，因行数上限与“删除/改名只动链接本身”的差异而回退）。

3. **错误码语义**
   - 悬空软链复用 `PATH_TRAVERSAL`；
   - 更精确可加 `PATH_DANGLING_SYMLINK`，需同步工具层映射与客户端提示。

4. **Windows `access` 与 POSIX 行为差异**
   - 同一段代码在两个平台走不同分支；
   - 修复后两者都收敛到拒绝，但平台差异应在测试中显式覆盖（当前 probe33 只在本机平台跑）。

## 5. UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- POSIX 主机上的“悬空软链写出沙箱”未实跑（本机为 Windows，走的是 realpath 抛错分支）。
- TOCTOU 竞态未构造。
- 软链创建权限不足时会打印 SKIP（本机可创建）。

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