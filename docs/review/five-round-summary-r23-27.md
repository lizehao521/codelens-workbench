# 五轮汇总 · 轮 23-27（v4 协议 · 待人工决策 → 择优适配）

> 汇总日期：2026-12-23 · 守护者（商汤小浣熊）独立复验确认 · 主日志 `RSI-REVIEW-LOG-NEW.md` 已含每轮记录 + 守护确认段。

## 五轮守护门禁总表（守护者独立复验 · 受管 node / 受管 Python）

| 轮次 | 靶区 | 变更单 | 全量测试 | D4（drift/missing/added） | 门禁结论 |
|---|---|---|---|---|---|
| 23 | code-review 子系统（从未作为靶区） | 4 单（R23-C1..C4）验收绿 | **474 文件 / 1461 suites / 3832 用例全绿** | 0 / 0 / 7 | 通过 |
| 24 | 死导出结算 + checkpoint 配置接线 | 16 单 + 1 登记（R24-C1..C17）验收绿 | **475 文件 / 1464 suites / 3839 用例全绿** | 0 / 0 / 8 | 通过 |
| 25 | 配置消费面收口（二） | 4 单 + 1 登记（R25-C1..C5）验收绿 | **479 文件 / 1472 suites / 3855 用例全绿** | 0 / 0 / 12 | 通过 |
| 26 | MCP 连接器契约面 | 5 单（R26-C1..C5）验收绿 | **480 文件 / 1475 suites / 3863 用例全绿** | 0 / 0 / 13 | 通过 |
| 27 | UI 插件子系统（从未作为靶区） | 7 单（R27-C1..C7）验收绿 | **481 文件 / 1477 suites / 3874 用例全绿** | 0 / 0 / 14 | 通过 |

> 每轮独立复验：typecheck（0 错）/ build（tsc + build-hash exit 0）/ 全量（failed=0）/ env 文档闸（83=83）/ 架构漂移（PASS 2.78.0）/ 行数棘轮（全达标）/ 扫描器自证（10/10）/ 手册漂移（PASS，轮 26/27）/ D4 独立复现（受管 Python）/ check-protected（改动路径 0 命中）——**五轮全部通过**。
> D4 基线未重锚（712 protected 原样），五轮新增判据文件以「added」计入，累计 **added 14**（轮 21-27）。

## D4 added 累计（轮 21-27 · 未重锚）

| 新增文件 | 归属 |
|---|---|
| `src/services/rsi/patch-false-green.ts` | 轮 21/22 |
| `tests/rsi-apply-patch-false-green.test.ts` | 轮 21/22 |
| `tests/rsi-product-generation-diff.test.ts` | 轮 21/22 |
| `tests/scripts/scan-capabilities.test.ts` | 轮 21/22 |
| `tests/code-review/review-type-safety-freshness.test.ts` | 轮 23 |
| `tests/code-review/review-empty-scope.test.ts` | 轮 23 |
| `tests/code-review/json5-syntax.test.ts` | 轮 23 |
| `tests/checkpoint-retention-config.test.ts` | 轮 24 |
| `tests/mcp-heartbeat-config.test.ts` | 轮 25 |
| `tests/env-shadow-config.test.ts` | 轮 25 |
| `tests/checkpoint-prune-explicit-limits.test.ts` | 轮 25 |
| `tests/config-prop-wiring.test.ts` | 轮 25 |
| `tests/mcp-connector-view.test.ts` | 轮 26 |
| `tests/plugins-controller.test.ts` | 轮 27 |

## 五轮核心成果（每轮选靶依据 = 从未被审 / 真实问题）

1. **轮 23（code-review）**：修掉类型安全缓存跨审查陈旧（假红/假绿）、空审全绿、`.json5` 结构级容忍（`.json` 严格不变）；扫描器新增导出级死导出巡检（1179→19）。
2. **轮 24（死导出结算）**：20 非 protected 死导出 19 删 + 1 接线（死清单 19→3 全 protected）；修掉死导出巡检注释自指盲点（selfcheck 10/10）；修掉 `CHECKPOINT_MAX_RUNS`/`CHECKPOINT_RETENTION_MB` 配置空转（`resolveRetentionLimits` 接线）。
3. **轮 25（配置消费面二）**：`MCP_HEARTBEAT_INTERVAL_MS` → `McpManagerService` 心跳接线（此前 0 消费）；删 AppConfig 8 个写-only 影子字段 + 2 dead map（顺带修掉 `FULLSTACK_ADAPT_DIMENSIONS` 非法 JSON 启动崩点）；`prune()` 显式 0/负数归一（`pruneLimit`）；新判据 `config-prop-wiring`（AppConfig 全字段必须被消费）。
4. **轮 26（MCP 连接器契约面）**：`PATCH enabled=false` 真断开 + 摘表注销工具（openapi 契约落地）；`connect` 成功持久化 `enabled=true`（失败 502 不写）/ `disconnect` 持久化 `false`；视图三字段真值化（`lastError`/`connectedAt`/`statusOf` 四态——此前恒假/恒 null/两态）。
5. **轮 27（UI 插件子系统）**：`toggle` 未知 id → 404（fail-closed，此前假成功 200 并污染 `plugins.json`）；构造器注入 `configPath`（拔掉「测试必写仓库文件」根因）；`create` 与 `import` 同 manifest 口径；精炼 289→276 行（删重复 interface + 6 处 any + 2 未用 schema）；新判据 11 例。

## 剩余风险（五轮累积 · 入册）

1. 3 protected 死导出维持（不可改，登记）：`baseline-audit.writeAuditLog` / `cross-generation-adversarial.RISK_LEVEL_JUSTIFICATION` / `generation-diff.build.SHELL_WRITE_COMMANDS`。
2. `AGENT_TOKEN_BUDGET_MAX_FACTOR` 写-only（`tokenBudgetMax/Step` 无读取方；启用自适应扩展属行为变更 → 产品裁决）。
3. `config-prop-wiring.test.ts` 文本引用近似（注释/字符串提及可假活）；只覆盖 AppConfig 含 extends 切片。
4. **D4 added 14 未入 protected**（等 guardian `--apply` 重锚；模型只提案，不自动重锚）。
5. `MergeService.checkpoints` 仅内存（重启 rollback 404）；JSON5 容忍结构级；apiConsumers 60 未引用近似；typeSafetyCache 失效挂在 `review()` 边界。
6. UI 插件后端 API（5 端点）已写未接线（client localStorage 平行实现 `client/src/plugins/store.ts`；接线需 client 写范围）。
7. `importJson` 错误形状与 `create/remove/toggle` 不统一；`persistPlugins` 写盘失败被 `catch {}` 静默吞掉；`create` 的 `custom-${Date.now().toString(36)}` 同毫秒可撞 id —— 均登记。
8. `server/config/plugins.json` 历史手工测试残留（`test-plugin`/`custom-mwxke6j4`）；openapi 仍未收录 plugins 5 端点。
9. 行数棘轮零余量：`mcp-manager.service.ts` 358/358、`runtime.ts` 534/534。
10. `connect` 持久化 enabled 是行为变化（此前不改 store）；`PATCH enabled=false` 的 disconnect 是 fire-and-forget（同步段已生效，`client.close()` 后台）；`statusOf='failed'` 保留至成功连接或显式断开。

## D4 重锚提案（累计 · 待 guardian 执行）

```
node scripts/reanchor-baseline.mjs --apply --reason="轮 21-27：新增判据与接线模块（scan-capabilities / code-review 三份 / rsi-apply 两份 / patch-false-green / checkpoint-retention-config / mcp-heartbeat-config / env-shadow-config / checkpoint-prune-explicit-limits / config-prop-wiring / mcp-connector-view / plugins-controller）纳入 protected"
```

> 前置：`--check` 已确认 drift 0 / missing 0（无尺子被删）；added 14 全为新增判据/接线模块。写前自动备份 + 追加 baseline-audit.jsonl。
