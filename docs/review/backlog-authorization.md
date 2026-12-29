# Backlog 外部条件单 · 用户授权记录

> 授权时间：2026-12-28 · 授权人：用户 · 记录：助手

## 授权范围（除 `.env*` 禁写外，全部授权 CodeLens 自主处理）

| 单 | 类型 | 原外部条件 | 授权后处理 |
|---|---|---|---|
| R84-C1 | 需人决策 | ADR-023 契约变更 | 授权 CodeLens 按契约变更流程自主执行（自证 + 留痕 + 可回滚提交）；改判据/契约将留提交，不影响判据塔一致性 |
| R83-C5 | 权限侧 | `.self-upgrade/backlog.json`、`RSI-REVIEW-LOG-NEW.md` 等 M 状态脏文件 | 授权 CodeLens 处理权限侧可写部分；**不写 `.self-upgrade/`**（协议禁写，如实标注） |
| R98-C2 | 权限侧 | `server/src/services/studio/` 未入库 | 授权 CodeLens 处理（白名单内可写） |
| R99-C2 / R100-C2 | 环境事实 | 浅克隆缺 tag（`check-review-independence` 基线红根因） | **已解决**：tag 补齐（2026-12-28 `git fetch origin --tags --depth=1`，30 个 v2.78.1-v2.88.7），CodeLens 可闭环 |

## 保持禁写（不授权）

- **R99-C3**：`.env*` 协议禁写（不可绕，用户明确保留）。

## 边界说明

- R84-C1 契约变更为高风险项：CodeLens 按协议流程自证并留痕，改判据/契约以可回滚提交落地；若判定影响判据塔一致性，按协议暂停待确认，不静默改尺子。
- R83-C5 涉及 `.self-upgrade/` 禁写目录：CodeLens 不写该目录，仅处理权限侧可写部分，禁写部分如实标注待外部条件。
- R99-C2/R100-C2 为环境事实：**已由助手拉取 tag 解决**（2026-12-28 `git fetch origin --tags --depth=1`，30 个 tag v2.78.1-v2.88.7，fetch exit 0），本地 tag 历史补全，`check-review-independence` 基线红根因消除；CodeLens 现可闭环。

## 高优先级标注

- 用户同意将授权单标注为高优先级：**R84-C1（ADR-023 契约变更）**、**R99-C2 / R100-C2（浅克隆缺 tag，现已可闭环）**、**R83-C5 / R98-C2（权限侧可写部分）** 进入 CodeLens 后续轮次优先处理池。
- R99-C3（`.env*` 禁写）保持不授权，不进入处理池。
