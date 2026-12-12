# RSI 审查 · 第三十八轮测试运行备注（2026-12-10）

范围：MCP 配置的写入口一致性
修复项：
1. `PATCH /mcp/servers/:id` 的 `env` 未复用 Create 的拒密 refine，可写入 `apiKey` 等键（明文落盘）。
2. 拒密正则整键锚定，`GITHUB_TOKEN` / `OPENAI_API_KEY` / `MY_SECRET_VALUE` 这类真实敏感键可以绕过；注释与错误文案却写“不得包含”。
3. `McpConfigStore.load` 只做浅类型判断，`args:[null]`、`env:{A:1}`、`cwd:123` 能通过并进入 spawn。
4. `McpConfigStore.patch` 用 `key in fields` 读原型链，继承属性会被写入配置。

## 1. 一次性对抗探针 probe40（Schema 双入口）

- 文件：`tmp/rsi-probe40.ts`（一次性，可删）
- 运行：`cd server && node --import tsx ../tmp/rsi-probe40.ts`
- 目的：Create 与 Patch 对敏感 env 键必须同规则拒绝；边界匹配不得误杀 `TOKENIZERS_PARALLELISM`；安全 env 与只改 name 仍通过。
- 覆盖：
  1. create `apiKey` → 拒；
  2. create `GITHUB_TOKEN` → 拒；
  3. create `OPENAI_API_KEY` → 拒；
  4. create `MY_SECRET_VALUE` → 拒；
  5. patch `apiKey` → 拒；
  6. patch `GITHUB_TOKEN` → 拒；
  7. create `TOKENIZERS_PARALLELISM` → 过（边界匹配不误杀）；
  8. patch `LOG_LEVEL` → 过；
  9. patch 只改 `name` → 过。
- 预期：9/9，exit 0。
- 实跑：
  ```
    ok create rejects apiKey -> false
    ok create rejects GITHUB_TOKEN -> false
    ok create rejects OPENAI_API_KEY -> false
    ok create rejects MY_SECRET_VALUE -> false
    ok patch rejects apiKey -> false
    ok patch rejects GITHUB_TOKEN -> false
    ok create keeps TOKENIZERS_PARALLELISM -> true
    ok patch accepts safe env -> true
    ok patch accepts name only -> true
  probe40: 9/9 passed
  ```
- 证据边界：修复前 Patch schema 无 refine；旧正则 `^(api-?key|...)$` 对 `GITHUB_TOKEN` 返回 false（不视为敏感）。本轮未回退源码复跑旧分数，probe40 为行为断言。

## 2. 一次性对抗探针 probe41（配置加载 / patch 原型）

- 文件：`tmp/rsi-probe41.ts`（一次性，可删）
- 运行：`cd server && node --import tsx ../tmp/rsi-probe41.ts`
- 目的：畸形条目必须被 `load()` 剔除，合法条目保留；patch 不得读取原型链属性，自有属性仍生效。
- 覆盖：
  1. 合法 `ok1`、`ok2` 保留；
  2. `args:[null]` 剔除；
  3. `env:{A:1}` 剔除；
  4. `cwd:123` 剔除；
  5. 合法 `cwd:'/tmp'` 保留；
  6. `Object.create({name:'evil'})` 的继承 `name` 不写入；
  7. 自有 `{name:'renamed'}` 正常写入。
- 预期：7/7，exit 0。
- 实跑：
  ```
    ok valid entries kept -> ["ok1","ok2"]
    ok bad args dropped -> false
    ok bad env dropped -> false
    ok bad cwd dropped -> false
    ok valid cwd kept -> "/tmp"
    ok inherited name ignored -> "n"
    ok own name applied -> "renamed"
  probe41: 7/7 passed
  ```
- 证据边界：旧 `load` 只判 `Array.isArray(s.args)` 与 `s.env` 的对象性；旧 `patch` 用 `key in fields`。两处均为静态可判定，probe41 为行为断言。

## 3. 回归

- `server/tests/mcp-command.test.ts`：16/16 PASS。
- `server/tests/mcp-connector.test.ts`：28/28 PASS。
- 运行方式：`test.run`，`root=server`，超时 120s。

## 4. 静态闸门

- `cd server && node node_modules/typescript/bin/tsc --noEmit`：exit 0，0 error。
- `cd server && node ../scripts/check-file-size.mjs`：943/943 达标、0 越线；`mcp-config.store.ts` 145 行，`mcp.schema.ts` 71 行。
- `code.review`：
  - `server/src/validators/mcp.schema.ts` → 0 问题（报告 `8ae46bb1-f490-48cc-8459-eeb0a278c434`）；改名 `mcpEnvSchema` 是自查的命名一致性，不是该报告项；最终复跑 0 问题（报告 `5d1ce708-c2b8-46d7-88ec-12a4baeda2d0`）。
  - `server/src/services/mcp/mcp-config.store.ts` → 1 条圈复杂度 11（filter 内联，报告 `7533c1a5-2102-4fea-9ff7-b510ce147403`），拆 `hasIdentity`/`isValidServerEntry` 后复跑 0 问题（报告 `91aaf739-c2c3-49df-8a7c-756fb92097e3`）。

## 5. 未执行（UNEXEC）

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- 真实 `PATCH /mcp/servers/:id` 经 HTTP 层写入敏感 env 后落盘的端到端复现未构造（schema 层已覆盖）。
- 畸形 `mcp-servers.json` 在真实 `McpManager.connect` 上的下游崩溃路径未构造（`load` 层已剔除）。
- 配置文件落盘权限（默认 umask，非 0600）未构造跨用户读取验证；Windows 上 mode 本身不生效。
- `.tsx` 组件用例仍受本运行态 React 19 `act is not a function` 影响。