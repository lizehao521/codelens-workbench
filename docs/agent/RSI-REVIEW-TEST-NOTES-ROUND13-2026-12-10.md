# RSI 审查测试运行备注（第十三轮，2026-12-10）

> 对应审查轮次：MCP 工具名净化（`server/src/services/mcp/mcp-tool-adapter.ts`），兼查 trace / skill 仓储。
> 本轮 `code.review` 上游返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」。
> 纪律：未改动 `tests/`；跑过写 PASS，条件不具备写 UNEXEC。

## 1. 非 ASCII 工具名消歧（probe20）

- 目的：
  1. `sanitizeSegment` 把非 ASCII 字符全部压成 `_` 后，纯中文/纯标点工具名会得到空串，旧实现统一回落 `t_`；
  2. 同一 MCP server 暴露 `查询` 与 `删除` 两个工具时，canonical 都是 `mcp.<server>.t_`，注册表后写覆盖先写，模型调用会路由到错误工具；
  3. 修复只对「净化后为空」的段追加原名的稳定短哈希，不影响任何 ASCII 命名（既有用例契约）。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe20.ts
  ```
- 预期：`probe20: 7/7 passed`，退出码 0。
- 实跑：PASS（7/7）。
- 覆盖：
  1. `查询` 与 `删除` canonical 不同；
  2. 两者保留 `mcp.srv.t_` 前缀；
  3. 同名重复调用结果稳定；
  4. `!!!` 与 `???` 不同；
  5. `github/get-issue` 仍是 `mcp.github.get_issue`（回归）；
  6. `github/2fast` 仍是 `mcp.github.t_2fast`（回归）；
  7. `github/Echo` 仍是 `mcp.github.echo`（回归）。

## 2. 回归用例

| 用例 | 目的 | 预期 | 实跑 |
| --- | --- | --- | --- |
| `tests/mcp-connector.test.ts` | canonical 命名/连接器契约 | 全绿 | 28/28 PASS |
| `tests/mcp-command.test.ts` | MCP 命令/配置 | 全绿 | 16/16 PASS |
| `tests/mcp-first-use-approval.test.ts` | 首次使用审批 | 全绿 | 6/6 PASS |

运行方式：

```bash
cd server && node node_modules/vitest/vitest.mjs run tests/mcp-connector.test.ts tests/mcp-command.test.ts tests/mcp-first-use-approval.test.ts --reporter=dot
```

## 3. 闸门

| 检查 | 结果 |
| --- | --- |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；mcp-tool-adapter 约 165 行） |

client 本轮零改动，未重跑 client 类型检查。

## 4. UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例（React 19 `act` 运行态不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- 真实 MCP server 暴露中文工具名的端到端注册未跑；probe20 只测 canonical 函数。
- 32 位 FNV 哈希的理论碰撞未构造（6 位 base36，约 2^31 空间）。

## 5. 遗留（沿用 + 本轮新增）

- `file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` / `RSI_AUTHOR_MODEL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。
- **新增**：ASCII 范围内仍可能撞名（`get-issue` 与 `get issue` 都净化成 `get_issue`）。canonical 函数必须保持确定性，不能在函数内按注册顺序加后缀；应在 `registerAll` 检测同 server 内 canonical 重复并拒绝/显式消歧。本轮未改。
- **新增**：`mcp-config.store.patch` 只做字段白名单合并，不校验 `env`/`args`/`cwd` 形状；非法值会先落盘，直到下次 `load()` 过滤才消失。建议在 patch 前复用 add 的校验。