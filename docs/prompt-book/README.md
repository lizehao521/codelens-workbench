# prompt-book（手册卷）

> 本目录是 CodeLens「手册」载体目录。当前唯一正文：
> [`CODELENS-EVOLUTION-PLAYBOOK-v4.1.md`](./CODELENS-EVOLUTION-PLAYBOOK-v4.1.md)
> （《CodeLens 代码演化提示词 v4（Agent 执行版）》v4.1 修订稿，34,071 bytes / 491 行，
> sha256 `9fbd5615497df707b80034b4c9f656635cb4f2ee7c9d348ed9d7cfe2d8e47066`，
> 轮 68 · R68-C1 自会话附件 `codelens-run/prompt-v41.md` 逐字节入库，正文一字未改）。

## 分工

| 载体 | 角色 |
|---|---|
| [`PERSONA-CODELENS-V1.md`](../../PERSONA-CODELENS-V1.md) | 人格稿（「魂」）——配套使用，不替代手册 |
| [`CODELENS-EVOLUTION-PLAYBOOK-v4.1.md`](./CODELENS-EVOLUTION-PLAYBOOK-v4.1.md) | 流程手册（v4.1：§0.5 外部价值三问 / §2 必要非充分 / §8.1 账本两列 / §13.1 项目级止损） |
| [`CAPABILITY-LEDGER.md`](../../CAPABILITY-LEDGER.md) | 能力账本（跨轮存量；新行八列口径，老行六列待 R11 迁移） |
| [`RSI-REVIEW-LOG-NEW.md`](../../RSI-REVIEW-LOG-NEW.md) | 逐轮执行流水 |

## 引用表说明（轮 68）

手册附录 A 的下游引用 `../prompt-book/README.md` 在入库前指向不存在的文件（目录本身缺失）。
按执行单 V4 口径「引用表不一致 → 修引用表，不改手册正文」：本 README 即补齐的引用落点，
手册正文保持逐字节原样。机检：`npm run check:doc-refs`（`scripts/check-doc-refs.mjs`，轮 68 新建）。