# E 节剩余风险处理最终汇总（轮 21-28 累积 · 守护者落盘）

> 守护者（商汤小浣熊）根据用户指示「剩下风险交给codelens」汇总轮 23-27 剩余风险（E-01..E-18）在轮 28 的择优适配结果。
> 日期：2026-12-23 · 协议：v4 第 8 轮（轮 28）· 模式：混合（诊断 → 2a 修复/精炼/增强；无 2b 重构 / 无 2c 新功能）。

## 一、E 节 18 项逐项处理状态

| 编号 | 风险 | 处理 | 状态 |
|---|---|---|---|
| E-01 | 3 protected 死导出维持 | 不可改（protected），本轮 check-protected 0/9 命中 | **维持**（R28-C9） |
| E-02 | AGENT_TOKEN_BUDGET_MAX_FACTOR 写-only | 产品裁决项，无消费方 | **维持**（R28-C9） |
| E-03 | config-prop-wiring 文本引用近似 | 升级 TS AST 标识符 + 排除测试 + 自证夹具（73 字段 0 dead） | **补强**（R28-C7） |
| E-04 | D4 added 未入 protected | 只提案不自动重锚（drift 0 / missing 0 / added 15） | **提案** |
| E-05 | MergeService.checkpoints 仅内存 | rollback 内存未命中回查落库快照（`merge-<resultId>`）；无快照仍 404 | **修掉**（R28-C1） |
| E-06 | JSON5 结构级容忍 | 完整文法未覆盖已文档化；换 parser 风险>收益 | **维持**（R28-C9） |
| E-07 | apiConsumers 60 未引用近似 | 基址按真实挂载 + BASE 前缀分离后缀匹配；45/105 → **69/105**（未引用 36） | **补强**（R28-C8） |
| E-08 | typeSafetyCache 失效边界 | 清空挂 review()（唯一生产入口），加 TTL 破坏共享 tsc | **维持**（R28-C9） |
| E-09 | UI 插件后端 API 已写未接线 | client localStorage 平行实现；client 写范围外；openapi 已收录 | **维持登记**（R28-C9） |
| E-10 | importJson 错误形状 | 统一 AppError（400 VALIDATION_ERROR / 409 PLUGIN_ID_EXISTS） | **修掉**（R28-C2） |
| E-11 | persistPlugins 静默吞写盘失败 | console.error 留痕（201 保持） | **修掉**（R28-C3） |
| E-12 | create 同毫秒撞 id | `custom-<base36>-<hex>` + has 唯一循环 | **修掉**（R28-C4） |
| E-13 | plugins.json 历史手工残留 | `test-plugin`/`custom-mwxke6j4` 0 引用；`server/config/` 写范围拒绝 | **登记**（写范围外） |
| E-14 | openapi 未收录 plugins | 5 端点 + 3 schema + plugins tag（1273→1486 行） | **修掉**（R28-C6） |
| E-15 | 行数棘轮零余量 | mcp-manager 358/358、runtime 534/534（本轮未触碰） | **维持登记**（R28-C9） |
| E-16 | connect 持久化 enabled 行为变化 | openapi 注明 + 判据钉住（重启自动连/断线重连开关） | **维持**（R28-C9） |
| E-17 | PATCH enabled=false fire-and-forget | 同步段已真断开（#dropLive 在首个 await 前）；改异步动 asyncHandler 计数闸 | **维持**（R28-C9） |
| E-18 | statusOf='failed' 保留 | lastErrors 是最近一次失败真值；超时回落=无证据改状态 | **维持**（R28-C9） |

**结果**：修掉 5（E-05/E-10/E-11/E-12/E-14）· 补强 2（E-03/E-07）· 维持 10（E-01/E-02/E-06/E-08/E-09/E-15/E-16/E-17/E-18 + E-04 提案）· 登记 1（E-13 写范围外）。

## 二、守护门禁总表（轮 28 · 守护者独立复跑）

| 门禁 | 守护者复跑 | 结果 |
|---|---|---|
| typecheck | `tsc --noEmit`（受管 node） | 0 错 |
| build | `tsc` + `build-hash.mjs` | 0 错；buildHash 已写 |
| 全量测试 | `vitest run --reporter=json`（guardian-round28-vitest.json） | **482 文件 / 1480 suites / 3882 用例全绿** |
| env 文档闸 | `assert-env-docs.mjs` | 83=83 |
| 架构漂移 | `check-arch-drift.mjs` | PASS（2.78.0） |
| 行数棘轮 | `check-file-size.mjs` | 1213/1213 达标 |
| D4 独立复现 | `guardian-d4-r25.py`（受管 Python） | drift 0 / missing 0 / added 15 |
| check-protected | `check-protected.mjs`（9 路径） | 0/9 命中 |
| 扫描器自证 | `scan-capabilities.mjs --selfcheck` | 10/10 PASS |

## 三、结论

1. **E 节剩余风险 18 项已全部有明确处置**：5 修掉、2 补强、10 维持、1 登记——无悬而未决的「未处理」项。
2. **D4 added 15（轮 21-28 累计）仍只提案**，未自动重锚（守护者不替用户重锚）。
3. **两处写范围外登记**：E-13（`server/config/plugins.json` 残留清理）、E-09（client 接线，client 写范围外）→ 待用户/授权。
4. **`CAPABILITY-LEDGER.md` 轮 28 提案未落盘**（沙箱拒绝写该路径）→ 待应用。
5. 主日志 `RSI-REVIEW-LOG-NEW.md` 已追加轮 28 完整闭环记录 + 守护者独立复验确认段（→2470 行）。
