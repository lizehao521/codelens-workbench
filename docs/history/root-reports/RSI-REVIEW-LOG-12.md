# RSI 第十二轮审查交付日志

> 日期：2026-12-10
> 范围：MCP 工具注册/冲突检查（registry）与 provider 能力/限额表（capabilities）。
> 对抗模式：`code.review` 上游仍为 HTTP 503（CodeArts 临时凭据过期），本轮采用「静态闸门 + 分层深读 + 可执行探针」的自递归对抗；probe9 4/4、probe10 17/17 全部通过。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

---

## P1（工具路由撞名漏检，已修）

### registry 的 MCP 冲突检查与注册 sanitize 不一致

- 位置：`server/src/services/tools/registry.service.ts` 的 `checkMcpToolConflict`
- 发现：旧实现用 `const wireName = canonical.replace(/\./g, '_')` 计算 MCP 工具的 wire 名；真实注册走 `sanitizeToolName(canonical)`，该函数会做 **64 字节截断、边界修剪、非法字符替换**。对超长 MCP 工具名（例如 140 个字符），两者结果长度不同：
  - 冲突检查拿原始替换串去和内置工具的 64 字节 wire 比对 → 漏检；
  - `reverseIndex` 是 first-wins，内置工具先注册；模型按 MCP wire 调用时，实际解析到内置工具并执行内置 handler。
  这是工具路由层的安全/正确性缺陷：本应拒绝的 MCP 注册被放行，调用被错误路由。
- 处置：冲突检查改用与注册完全相同的 sanitize：
  ```ts
  // Check wire name conflict with builtin tools. 必须用注册时的同一套
  // sanitize（含 64 字节截断/边界修剪），不能只 replace('.', '_')：
  // 超长 canonical 的原始替换串与真实 wireName 不同长度，冲突会被漏检，
  // 导致 MCP 工具与内置工具在 reverseIndex 里撞名、路由到错误工具。
  const wireName = sanitizeToolName(canonical);
  ```
- 验证：`tmp/rsi-probe9.ts` 4/4 —— 140 字符 MCP 工具名的 wire 冲突被检出、`sanitizeToolName` 结果 ≤64、reverseIndex 能按真实 wire 解析回内置工具、无关工具名不误报。
- 约束：文件 200 行，低于 300 行上限。

---

## P2（任意 provider 字符串沿原型链取值，已修）

### capabilitiesFor / limitsFor 未做 own-property 判定

- 位置：`server/src/providers/capabilities.ts`
- 发现：`provider` 来自请求体，只受 `z.string().min(1).max(64)` 约束，任意字符串都会进入查表：
  - `capabilitiesFor('toString')` → `CAPABILITIES['toString']` 命中 `Object.prototype.toString`（函数），`.nativeTools`、`.contextWindow`、`.toolChoiceValues` 全是 `undefined`；
  - `limitsFor('__proto__')` → 返回 `Object.prototype`，`.maxOutputTokens` 等为 `undefined`。
  后果是渠道判定、token 预算、限速参数拿到 `undefined` 而不是 `custom` 兜底；不同 JavaScript 引擎/原型扩展下行为还可能漂移。
- 处置：两处都改为 own-property 判定：
  ```ts
  export function limitsFor(providerId: string): ModelLimits {
    // 与 capabilitiesFor 同因：任意 provider 字符串不得沿 Object.prototype 取值。
    return Object.hasOwn(LIMITS, providerId) ? LIMITS[providerId]! : LIMITS.custom!;
  }

  export function capabilitiesFor(providerId: string): ProviderCapabilities {
    // 不能用 CAPABILITIES[providerId] 直接判空：provider 来自请求体，任意字符串
    // 都可能命中 Object.prototype（'toString'/'constructor'/'__proto__'），
    // 返回函数或原型对象，后续读取 nativeTools/contextWindow 得到 undefined。
    return Object.hasOwn(CAPABILITIES, providerId)
      ? CAPABILITIES[providerId]!
      : CAPABILITIES.custom!;
  }
  ```
- 验证：`tmp/rsi-probe10.ts` 17/17 —— `toString`/`constructor`/`__proto__`/`hasOwnProperty`/`valueOf` 五个原型键，均回落到 `custom` 的能力与限额；`toolChoiceValues` 仍是数组；`nvidia` 的 `supportsSystemRole:false` 与 `openai` 的 128k 行不受影响。
- 约束：文件 110 行。

---

## P3（记录，未改）

1. **`uniquifyWireNames` 的 `#n` 分支在 `registerAll` 下不可达**
   - 位置：`server/src/utils/tool-name.ts` + `registry.service.ts`
   - 批量内重复 canonical 时，函数把后续条目的 key 存成 `${canonical}#${seen}`；但 `registerAll` 对每个 def 只做 `wireNames.get(def.name)!`，重复条目都会取到首个 wire，随后 `register` 抛「tool already registered」。`#n` 分支实际不可达，注释与行为不一致。当前内置工具名集合无重复，未触发；建议改用索引遍历或删除 `#n` 分支。

2. **`checkMcpToolConflict` 只检查 builtin**
   - 位置：`registry.service.ts`
   - 两个不同原始 MCP 工具名 sanitize 后相同时（如 `foo/bar` 与 `foo bar`），不互相检查；后注册者可能覆盖先注册者。建议 controller 对同一 server 的 sanitize 结果做集合去重。

3. **`register` 直接信任调用方传入的 `wireName`**
   - 位置：`registry.service.ts`
   - `registerAll` 会计算唯一 wire，但单条注册（MCP 重连）不做长度/唯一性校验；上游传错会污染 reverseIndex。建议加 `sanitizeToolName` + 冲突断言，需先确认 MCP 重连的 overwrite 语义。

4. **`client/src/lib/format.ts` 的 `countCodeLines('a\n') === 2`**
   - 尾随换行多算一行；纯展示口径，改动需同步 UI 行数预期。沿用上一轮记录。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe9.ts`（MCP wire 冲突） | PASS（4/4） |
| `tmp/rsi-probe10.ts`（原型链兜底） | PASS（17/17） |
| `tests/capability-registry.test.ts` | PASS（16/16） |
| `tests/mcp-connector.test.ts` | PASS（28/28） |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；registry 200 行、capabilities 110 行） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe9.ts
cd server && node --import tsx ../tmp/rsi-probe10.ts
cd server && node node_modules/vitest/vitest.mjs run tests/capability-registry.test.ts tests/mcp-connector.test.ts --reporter=dot
cd server && node ../scripts/check-file-size.mjs
```

UNEXEC：

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 临时凭据过期）。
- `server/tests` 下没有独立的 `tool-name.test.ts`（`*tool-name*` 命中 0），wire 命名的现有覆盖在 `mcp-connector` 与 probe9；建议后续把「64 字节截断冲突」固化为正式用例（测试属人所有，未改）。

遗留项（沿用，状态不变）：

- `scripts/file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。

---

## 变更文件

- 修改：`server/src/services/tools/registry.service.ts`（MCP wire 冲突检查）
- 修改：`server/src/providers/capabilities.ts`（能力/限额 own-property 兜底）
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND6-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe9.ts`、`tmp/rsi-probe10.ts`（可删除）

采纳边界：`server/src/services/tools/`、`server/src/providers/` 均不在 D1 自动采纳面，合并时需人工 promote。