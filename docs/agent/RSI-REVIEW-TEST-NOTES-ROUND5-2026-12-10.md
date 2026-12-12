# RSI 审查测试运行备注（第五轮，2026-12-10）

> 对应审查轮次：工具输入 Schema 编译（schema-validator）与检查点新建文件白名单（agent-loop.helpers）。
> 纪律：未改动 `tests/`；跑过写 PASS，条件不具备写 UNEXEC。

## 1. 工具 inputSchema 数值枚举 / 嵌套 required（probe8）

- 目的：
  1. `type:'integer', enum:[0,1,2]` 必须拒绝 `5` 与 `1.5`，只接受枚举字面量；
  2. 嵌套对象的 `required` 必须生效（缺 `mode` 拒绝）；
  3. 嵌套 `additionalProperties:false` 必须拒绝多余字段；
  4. 顶层 `required` 不被本次改动破坏。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe8.ts
  ```
- 预期：`probe8: 7/7 passed`，退出码 0。
- 实跑：PASS（7/7）。

## 2. rename 新目标进入检查点白名单（probe7）

- 目的：`selectCreatedFiles` 对 `operation=rename` 必须把 `newPath` 纳入新建文件候选；空白目标、缺 `newPath`、非 `fs.write` 均不得纳入；`create` 行为不变。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe7.ts
  ```
- 预期：`probe7: 5/5 passed`，退出码 0。
- 实跑：PASS（5/5）。

## 3. 回归用例

统一运行方式：

```bash
cd server && node node_modules/vitest/vitest.mjs run <文件> --reporter=dot
```

| 用例 | 目的 | 预期 | 实跑 |
| --- | --- | --- | --- |
| `tests/security-gateway.test.ts` | schema 校验 + 路径准入 + 风险升级 | 全绿 | 10/10 PASS |
| `tests/tool-forge.test.ts` | 工具宏定义与参数契约 | 全绿 | 19/19 PASS |
| `tests/tools-selftest.test.ts` | 内置工具自检链路 | 全绿 | 10/10 PASS |

说明：现有测试集没有 `schema-validator` 的专用用例（`*schema*` 仅命中 `session-title-schema.test.ts`），本轮由 probe8 补位；建议后续正式用例固化数值枚举与嵌套 required 两条断言。

## 4. 闸门

| 检查 | 结果 |
| --- | --- |
| server `tsc --noEmit` | PASS（0 error） |
| client `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；schema-validator 102 行、agent-loop.helpers 84 行） |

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
- `client/src/lib/format.ts` 的 `countCodeLines('a\n') === 2`（尾随换行多算一行，展示口径，未改）。