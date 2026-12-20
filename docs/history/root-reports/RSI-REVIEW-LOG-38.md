# RSI 审查日志 · 第三十八轮（2026-12-10）

> 模式：RSI 自我递归对抗。`code.review` 本轮可用（非对抗模式，`adversaryRecord: null`），
> 配合静态闸门与一次性对抗探针。审查面：MCP 配置写入口 `CreateMcpServerSchema` /
> `PatchMcpServerSchema` / `McpConfigStore`（Create、PATCH、落盘、加载）。
>
> 结论：0 条 P1、3 条 P2（已修）、4 条 P3（记录）。未改动任何测试文件。

---

## 一、P2（已修）

### P2-1 PATCH 是拒密规则的旁路

- 位置：`server/src/validators/mcp.schema.ts` 的 `PatchMcpServerSchema.env`
- 证据：Create 的 `env` 用 `mcpEnvSchema.refine(...)` 拒绝敏感键；Patch 只写
  `z.record(z.string(), z.string().max(512)).optional()`，没有同一条 refine。
- 影响：`PATCH /mcp/servers/:id {"env":{"apiKey":"sk-live"}}` 能通过 Schema，
  经 `McpConfigStore.patch` 明文写入 `config/mcp-servers.json`，绕开 Create 的拒密规则。
- 修复：Patch 复用同一个 `mcpEnvSchema`，让两个写入口共用一条规则。
- 反证：probe40 的 `patch rejects apiKey`、`patch rejects GITHUB_TOKEN` 通过。

### P2-2 拒密正则整键锚定，真实敏感键可绕过

- 位置：`server/src/validators/mcp.schema.ts` 的 `SENSITIVE_ENV_KEY_RE`
- 证据：旧正则 `/^(api-?key|token|secret|password|authorization|cookie)$/i` 只匹配
  “完全等于这些词”的键名；`GITHUB_TOKEN`、`OPENAI_API_KEY`、`MY_SECRET_VALUE`
  都返回“不敏感”，但错误文案写的是“不得包含”。
- 影响：常见 secret 环境变量可被 Create/PATCH 接受并明文落盘，拒密规则名存实亡。
- 修复：改为边界匹配
  `/(^|[_-])(api[_-]?key|token|secret|password|authorization|cookie)($|[_-])/i`；
  `TOKENIZERS_PARALLELISM` 这类含 `token` 子串的无害键不被误杀。
- 反证：probe40 的 create/patch `GITHUB_TOKEN`、`OPENAI_API_KEY`、`MY_SECRET_VALUE`
  均拒绝，`TOKENIZERS_PARALLELISM` 仍通过。

### P2-3 配置加载只做浅校验，畸形条目进入 spawn

- 位置：`server/src/services/mcp/mcp-config.store.ts` 的 `load()`
- 证据：旧实现只判 `Array.isArray(s.args)`、`s.env` 是否为对象；
  `args:[null]`、`env:{A:1}`、`cwd:123` 都能通过。
  `cwd` 完全没有类型判断；`args` 的元素类型、`env` 的值类型均未校验。
- 影响：人工编辑或旧版本残留的畸形条目进入 `McpManager.connect`，
  在 `spawn` 层才抛 `ERR_INVALID_ARG_TYPE` / `cwd` 类型错误，表现为连接反复失败/重连，
  且 `load()` 每次都把坏条目带回来。
- 修复：新增 `isStringArray`、`isStringRecord`、`hasIdentity`、`isValidServerEntry`，
  对 `id/name/command/args/env/cwd/enabled` 逐项做运行期校验；
  `load()` 用 `filter(isValidServerEntry)` 剔除坏条目。
- 反证：probe41 的 `args:[null]`、`env:{A:1}`、`cwd:123` 均被剔除；
  两个合法条目保留，合法 `cwd:'/tmp'` 保留。

---

## 二、P3（记录，未改）

1. **Patch 未 `.strict()`**：Create 是 strict，Patch 不是；未知字段被 Zod 默认 strip，
   不造成污染，但两个写入口契约不一致。未改，避免破坏携带旧字段的客户端。
2. **配置文件重复 id 不去重**：`load()` 保留重复条目，`get()` 返回第一条，
   `connect` 按 id 覆盖 live；人工编辑可制造不确定行为。建议按 id 去重并保留最后一条。
3. **落盘权限依赖 umask**：`save()` 未显式 `mode: 0o600`，而文件里保存 `env` 值；
   多用户主机上同机用户可能读取。Windows 上 mode 本身不生效，需与部署形态一起定。
4. **加载侧无长度阈值**：Schema 限制 `env` 值 512、`args` 32 条，但手工编辑文件后
   `load()` 只校验类型，不校验长度；超长值仍可进入 spawn。
5. **`get()` 每次 `load()` 全量读文件**：配置条目多时 O(n) 读盘；当前配置量小，
   记录为可优化点，非缺陷。

---

## 三、验证证据

### 3.1 对抗探针

| 探针 | 运行方式 | 目的 | 预期 | 实跑 |
|---|---|---|---|---|
| `tmp/rsi-probe40.ts` | `cd server && node --import tsx ../tmp/rsi-probe40.ts` | Create/Patch 拒密一致；边界匹配不误杀 | 9/9，exit 0 | `probe40: 9/9 passed` |
| `tmp/rsi-probe41.ts` | `cd server && node --import tsx ../tmp/rsi-probe41.ts` | 畸形条目剔除；patch 不读原型链 | 7/7，exit 0 | `probe41: 7/7 passed` |

probe40 实际输出：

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

probe41 实际输出：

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

证据边界：修复前 Patch schema 无 refine；旧正则对 `GITHUB_TOKEN` 判定为“不敏感”；
旧 `load` 只做浅类型判断；旧 `patch` 用 `key in fields`。以上均为静态可判定，
本轮未回退源码复跑旧分数，探针为新增行为断言。

### 3.2 回归

| 用例 | 结果 |
|---|---|
| `server/tests/mcp-command.test.ts` | 16/16 PASS |
| `server/tests/mcp-connector.test.ts` | 28/28 PASS |

### 3.3 静态闸门

| 项 | 结果 |
|---|---|
| `cd server && node node_modules/typescript/bin/tsc --noEmit` | exit 0，0 error |
| `cd server && node ../scripts/check-file-size.mjs` | 943/943 达标、0 越线；`mcp-config.store.ts` 145 行、`mcp.schema.ts` 71 行 |
| `code.review` `mcp.schema.ts` | 0 问题（报告 `8ae46bb1-f490-48cc-8459-eeb0a278c434`、`5d1ce708-c2b8-46d7-88ec-12a4baeda2d0`） |
| `code.review` `mcp-config.store.ts` | 首轮 1 条圈复杂度 11（报告 `7533c1a5-2102-4fea-9ff7-b510ce147403`），拆函数后 0 问题（报告 `91aaf739-c2c3-49df-8a7c-756fb92097e3`） |

行数闸残留提示：`server/src/utils/ssrf-guard.ts` 已缩到 300 行，可从豁免清单移除；
该清单属人所有，本轮未动。

---

## 四、UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- 真实 `PATCH /mcp/servers/:id` 经 HTTP 层写入敏感 env 后落盘的端到端复现未构造
  （Schema 层已覆盖）。
- 畸形 `mcp-servers.json` 在真实 `McpManager.connect` 上的下游崩溃路径未构造
  （`load` 层已剔除）。
- 配置文件落盘权限（默认 umask、非 0600）未做跨用户读取验证；Windows 上 mode 不生效。
- `.tsx` 组件用例仍受本运行态 React 19 `act is not a function` 影响。

---

## 五、变更文件

- `server/src/validators/mcp.schema.ts`
- `server/src/services/mcp/mcp-config.store.ts`
- `docs/agent/RSI-REVIEW-TEST-NOTES-ROUND32-2026-12-10.md`
- `tmp/rsi-probe40.ts`、`tmp/rsi-probe41.ts`（一次性探针，可删除）

采纳边界：`server/src/validators/` 与 `server/src/services/` 均不在 D1 自动采纳面
（D1 仅限 `src/tools/`、`src/utils/`、`client/src/components/`），合并时需人工 promote；
测试文件未改，无需重锚。