# RSI 第十一轮审查交付日志

> 日期：2026-12-10
> 范围：工具 inputSchema 编译器（schema-validator）与检查点新建文件白名单（agent-loop.helpers）。
> 对抗模式：`code.review` 上游仍为 HTTP 503（CodeArts 临时凭据过期），本轮采用「静态闸门 + 分层深读 + 可执行探针」的自递归对抗；probe7 5/5、probe8 7/7 全部通过。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

---

## P1（Schema 校验绕过，已修）

### schema-validator 数值枚举形同虚设

- 位置：`server/src/services/tools/schema-validator.ts` 的 `baseType`（number/integer 分支）
- 发现：旧实现把基础类型并进 union：
  ```ts
  return z.union([schema, ...literals.map((v) => z.literal(v))]);
  ```
  当 schema 声明 `type:'integer', enum:[0,1,2]` 时，实际语义是 `z.union([z.number().int(), 0, 1, 2])` —— **任意整数都合法**，枚举约束完全失效。工具 handler 因此会收到声明之外的值（如 `level=5`），把本应在 Schema 层拦下的非法入参放进了业务逻辑。
- 处置：只允许枚举字面量：
  ```ts
  if (Array.isArray(node.enum)) {
    const literals = node.enum.filter((v): v is number => typeof v === 'number');
    if (literals.length > 0) {
      return z.union(literals.map((v) => z.literal(v)) as [z.ZodLiteral<number>, ...z.ZodLiteral<number>[]]);
    }
  }
  ```
- 验证：`tmp/rsi-probe8.ts` 7/7 —— `5` 拒绝、`1.5` 拒绝、`1` 通过；同时覆盖嵌套 required 与 strict 场景（见 P2）。
- 约束：文件 102 行，远低于 300 行上限。

---

## P2（校验与回滚缺口，已修）

### P2-1 嵌套对象的 `required` 被忽略

- 位置：`schema-validator.ts` 的 object 分支
- 发现：`baseType` 构造嵌套 object 时只遍历 `properties` 并全部设为可选，不读取该层自己的 `required`。例如：
  ```json
  { "type":"object", "properties": { "cfg": {
      "type":"object",
      "properties": { "mode": {"type":"string"}, "level": {"type":"integer"} },
      "required": ["mode"]
  } }, "required": ["cfg"] }
  ```
  `{ "cfg": { "level": 1 } }` 旧实现可以通过，嵌套必填形同建议。
- 处置：object 分支读取 `node.required`，未在 required 中的字段才 `.optional()`：
  ```ts
  const required = new Set(
    Array.isArray(node.required) ? node.required.filter((k): k is string => typeof k === 'string') : [],
  );
  const shape: Record<string, z.ZodType> = {};
  for (const [key, child] of Object.entries(properties)) {
    const compiled = baseType(child);
    shape[key] = required.has(key) ? compiled : compiled.optional();
  }
  ```
- 验证：probe8 —— 缺 `mode` 拒绝、`{mode:'fast',level:1}` 通过、嵌套 strict 拒绝多余字段、顶层 required 仍生效。
- 兼容性：顶层 required 逻辑不变；嵌套 schema 从未声明 required 的工具不受影响。回归 `security-gateway` 10/10、`tool-forge` 19/19、`tools-selftest` 10/10 全绿。

### P2-2 rename 目标漏出检查点新建文件白名单

- 位置：`server/src/services/agent/agent-loop.helpers.ts` 的 `selectCreatedFiles`
- 发现：函数只收集 `operation ∈ {create, overwrite, append}` 的 `args.path`。`rename` 的目标文件在执行前可能不存在：
  - `capture` 阶段白名单拍不到它（目标不存在，manifest 为空）；
  - `captureAfter` 的 `createdFiles` 又不包含 `newPath`；
  - 回滚时没有 added 记录，改名后的新文件会残留。
  目标原本存在时由 capture 记录 before，captureAfter 会因 `before.some(relPath === ...)` 跳过，不会重复。
- 处置：rename 时把 `newPath` 一并纳入候选；统一用 `add()` 过滤空白值：
  ```ts
  for (const item of items) {
    if (item.toolCall.tool_name !== 'fs.write') continue;
    const operation = item.args?.operation;
    if (typeof operation !== 'string') continue;
    if (['create', 'overwrite', 'append'].includes(operation)) add(item.args?.path);
    if (operation === 'rename') add(item.args?.newPath);
  }
  ```
- 验证：`tmp/rsi-probe7.ts` 5/5 —— rename 的 `newPath` 被收集、`create` 行为不变、空白 `newPath` 忽略、缺 `newPath` 忽略、非 `fs.write` 忽略。
- 约束：文件 84 行。

---

## P3（记录，未改）

1. **`countCodeLines('a\n') === 2`**
   - 位置：`client/src/lib/format.ts`
   - 尾随换行多算一行；纯展示口径。改动需同步 UI 行数预期，本轮未动。

2. **顶层 `required` 未过滤非字符串**
   - 位置：`schema-validator.ts` 的 `compileInputSchema`
   - 顶层用 `new Set(schema.required ?? [])`，嵌套分支则过滤 `typeof k === 'string'`；非法 schema 下行为仍安全（`required.has` 不会误命中），但两处防护不一致。建议统一成一个 `requiredSet(node)` 辅助。

3. **`selectFilesToSnapshot` 对所有操作读取 `newPath`**
   - 位置：`agent-loop.helpers.ts`
   - 当前工具 schema `additionalProperties:false`，非 rename 传入 `newPath` 会被 Schema 拒绝，故无实际影响；但函数是导出的纯函数，复用方可能绕过 Schema。建议收紧为仅 rename 读取。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe8.ts`（数值枚举 / 嵌套 required / strict） | PASS（7/7） |
| `tmp/rsi-probe7.ts`（rename 白名单） | PASS（5/5） |
| `tests/security-gateway.test.ts` | PASS（10/10） |
| `tests/tool-forge.test.ts` | PASS（19/19） |
| `tests/tools-selftest.test.ts` | PASS（10/10） |
| server `tsc --noEmit` | PASS（0 error） |
| client `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；schema-validator 102 行、agent-loop.helpers 84 行） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe8.ts
cd server && node --import tsx ../tmp/rsi-probe7.ts
cd server && node node_modules/vitest/vitest.mjs run tests/security-gateway.test.ts tests/tool-forge.test.ts tests/tools-selftest.test.ts --reporter=dot
cd server && node ../scripts/check-file-size.mjs
```

UNEXEC：

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 临时凭据过期）。
- 现有测试集没有 `schema-validator` 专用用例（`*schema*` 仅命中 `session-title-schema.test.ts`），本轮由 probe8 补位；建议后续正式用例固化「数值枚举 + 嵌套 required」两条断言（测试属人所有，未改）。

遗留项（沿用，状态不变）：

- `scripts/file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。

---

## 变更文件

- 修改：`server/src/services/tools/schema-validator.ts`（数值枚举、嵌套 required）
- 修改：`server/src/services/agent/agent-loop.helpers.ts`（rename 目标纳入白名单）
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND5-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe7.ts`、`tmp/rsi-probe8.ts`（可删除）

采纳边界：`server/src/services/tools/`、`server/src/services/agent/` 均不在 D1 自动采纳面，合并时需人工 promote。