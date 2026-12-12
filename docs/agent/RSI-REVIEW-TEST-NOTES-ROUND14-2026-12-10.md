# RSI 审查测试运行备注（第十四轮，2026-12-10）

> 对应审查轮次：MCP 管理器自动重连（`server/src/services/mcp/mcp-manager.service.ts`）。
> 本轮 `code.review` 上游返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

## 1. 初始连接失败必须安排重连（probe21）

- 目的：
  1. 初始 connect 失败时 `live` 尚不存在；旧实现 `#scheduleReconnect` 第一行 `if (!live) return`，因此永不重试；
  2. 修复后重连计时器与尝试计数独立于 `live`，初始失败也会安排退避；
  3. `disconnect` 必须清理待执行计时器与尝试计数。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe21.ts
  ```
- 预期：`probe21: 5/5 passed`，退出码 0。
- 实跑：PASS（5/5）。
- 覆盖：
  1. `connect` 返回 `failed`；
  2. 初始失败后 `reconnectTimers.size === 1`；
  3. 计时器触发前尝试计数仍为 0；
  4. `disconnect` 清空计时器；
  5. `disconnect` 清空尝试计数。

## 2. 心跳失败必须先摘掉僵死 live（probe22）

- 目的：
  1. 旧实现心跳失败只 `#stopHeartbeat`，保留 `live`；退避到点后 `#connectOnce` 看到 `live.has(serverId)` 直接返回 `connected`，**实际从未重连**；
  2. 同时 `statusOf` 仍是 `connected`，工具调用永久打向已死客户端；
  3. 修复后心跳失败先 `#dropLive`（摘表、注销工具、关闭客户端），再安排重连。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe22.ts
  ```
- 预期：`probe22: 5/5 passed`，退出码 0。
- 实跑：PASS（5/5）。
- 覆盖：
  1. 连接成功（`deadping` 假服务器 ping 永远失败，其余协议面正常）；
  2. 连接后状态为 `connected`；
  3. 140ms 后（心跳间隔 20ms）状态变为 `disconnected`；
  4. 工具注销被调用；
  5. 已安排重连计时器。
- 辅助文件：`tmp/mcp-dead-ping.mjs`（一次性假 MCP stdio 服务器：`initialize`/`tools/list` 正常，`ping` 返回 `-32603`）。

## 3. 回归用例

| 用例 | 目的 | 预期 | 实跑 |
| --- | --- | --- | --- |
| `tests/mcp-connector.test.ts` | 连接/工具代理/canonical | 全绿 | 28/28 PASS |
| `tests/mcp-command.test.ts` | 命令与配置 | 全绿 | 16/16 PASS |
| `tests/mcp-first-use-approval.test.ts` | 首次使用审批 | 全绿 | 6/6 PASS |

运行方式：

```bash
cd server && node node_modules/vitest/vitest.mjs run tests/mcp-connector.test.ts tests/mcp-command.test.ts tests/mcp-first-use-approval.test.ts --reporter=dot
```

## 4. 闸门

| 检查 | 结果 |
| --- | --- |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；mcp-manager 358 行，恰在上限） |

client 本轮零改动，未重跑 client 类型检查。

## 5. UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例（React 19 `act` 运行态不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- 真实长退避（1s/2s/4s/8s/16s）与“达到 5 次后 markFailed”的完整路径未实跑；probe22 只验证第一次心跳失败后的摘除与首次调度。
- 多进程/多实例同时重连未构造。

## 6. 遗留（沿用）

- `file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` / `RSI_AUTHOR_MODEL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。
- MCP ASCII 工具名仍可能撞名（`get-issue` 与 `get issue`）；建议在 `registerAll` 检测同 server canonical 重复。
- `mcp-config.store.patch` 未校验 `env`/`args`/`cwd` 形状。