# RSI 审查测试运行备注（第六轮，2026-12-10）

> 对应审查轮次：MCP 工具冲突检查（registry）与 provider 能力/限额表（capabilities）。
> 纪律：未改动 `tests/`；跑过写 PASS，条件不具备写 UNEXEC。

## 1. MCP wire 冲突检查（probe9）

- 目的：`checkMcpToolConflict` 计算 wireName 时必须与注册时的 `sanitizeToolName` 完全一致（含 64 字节截断、边界修剪）。超长 MCP canonical 的原始 `replace('.', '_')` 串与真实 wireName 不同，旧实现会漏检与内置工具的撞名。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe9.ts
  ```
- 预期：`probe9: 4/4 passed`，退出码 0。
- 实跑：PASS（4/4）。
- 覆盖断言：
  1. 140 字符 MCP 工具名的 wire 冲突被检出；
  2. `sanitizeToolName` 结果 ≤ 64；
  3. reverseIndex 能按真实 wire 解析回内置工具；
  4. 无关工具名不误报冲突。

## 2. provider 能力/限额表的原型链兜底（probe10）

- 目的：`provider` 是请求体里的任意字符串，`capabilitiesFor`/`limitsFor` 不得沿 `Object.prototype` 取值。`toString`/`constructor`/`__proto__`/`hasOwnProperty`/`valueOf` 必须回落到 `custom`。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe10.ts
  ```
- 预期：`probe10: 17/17 passed`，退出码 0。
- 实跑：PASS（17/17）。
- 覆盖断言：5 个原型键 × 能力/限额/数组完整性 3 类，加 nvidia 行不变、openai 行不变。

## 3. 回归用例

统一运行方式：

```bash
cd server && node node_modules/vitest/vitest.mjs run <文件> --reporter=dot
```

| 用例 | 目的 | 预期 | 实跑 |
| --- | --- | --- | --- |
| `tests/capability-registry.test.ts` | provider 能力表/限额表/模型能力 | 全绿 | 16/16 PASS |
| `tests/mcp-connector.test.ts` | MCP 注册、冲突检查、wire 解析 | 全绿 | 28/28 PASS |

说明：`server/tests` 下没有独立的 `tool-name.test.ts`（`*tool-name*` 命中 0），wire 命名的现有覆盖在 `mcp-connector` 与本轮 probe9；建议后续把 64 字节截断冲突固化为正式用例（测试属人所有，未改）。

## 4. 闸门

| 检查 | 结果 |
| --- | --- |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；registry 200 行、capabilities 110 行） |

client 本轮零改动，未重跑 client 类型检查。

## 5. UNEXEC

- `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例（React 19 `act` 运行态不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。

## 6. 遗留（沿用）

- `file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。
- `uniquifyWireNames` 对批量内重复 canonical 生成 `#n` key，但 `registerAll` 只按 canonical 取首个；`checkMcpToolConflict` 只检查 builtin，不检查 MCP 之间 sanitize 后撞名（本轮记为 P3，未改）。