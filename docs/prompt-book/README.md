# prompt-book（手册卷）

> 本目录是 CodeLens「手册」载体目录。
> **现行执行协议仍为 v4.1**（`AGENTS.md` / `README.md` 均指向它）；v5.1–v5.5 是演进稿，未替代 v4.1，按变更说明逐版审阅后再决定是否切换。

## 版本索引

| 版本 | 文件 | 规模 | 状态 | 一句话 |
|---|---|---|---|---|
| v4.1 | [`CODELENS-EVOLUTION-PLAYBOOK-v4.1.md`](./CODELENS-EVOLUTION-PLAYBOOK-v4.1.md) | 34,071 B / 491 行 | **现行** | §0.5 外部价值三问 / §2 必要非充分 / §8.1 账本两列 / §13.1 项目级止损 |
| v5.1 | [`CODELENS-EVOLUTION-PLAYBOOK-v5.1.md`](./CODELENS-EVOLUTION-PLAYBOOK-v5.1.md) | 35,538 B / 538 行 | 演进稿 | 边生产边验证：单循环四步 + 逐单门 + 双轨在制 |
| v5.2 | [`CODELENS-EVOLUTION-PLAYBOOK-v5.2.md`](./CODELENS-EVOLUTION-PLAYBOOK-v5.2.md) | 38,534 B / 571 行 | 演进稿 | 补 7 处执行缺口（见 [`v5.2-变更说明.md`](./v5.2-变更说明.md)） |
| v5.3 | [`CODELENS-EVOLUTION-PLAYBOOK-v5.3.md`](./CODELENS-EVOLUTION-PLAYBOOK-v5.3.md) | 42,572 B / 635 行 | 演进稿 | token 治理（见 [`v5.3-变更说明.md`](./v5.3-变更说明.md)） |
| v5.4 | [`CODELENS-EVOLUTION-PLAYBOOK-v5.4.md`](./CODELENS-EVOLUTION-PLAYBOOK-v5.4.md) | 45,539 B / 702 行 | 演进稿 | 权限治理（见 [`v5.4-变更说明.md`](./v5.4-变更说明.md)） |
| v5.5 | [`CODELENS-EVOLUTION-PLAYBOOK-v5.5.md`](./CODELENS-EVOLUTION-PLAYBOOK-v5.5.md) | 65,957 B / 839 行 | 演进稿 | 模型绑定与判据题卡写实（见 [`v5.5-变更说明.md`](./v5.5-变更说明.md)） |

> 版本关系：v5.1 起为连续演进稿（v5.1 → v5.2 → v5.3 → v5.4 → v5.5），逐版保留原文件与变更说明；v5.5 含 §17 模型适配、§18 判据塔与题卡条款。
> 规模口径：`awk 'END{print NR}'` 行数 + `wc -c` 字节数（v4.1 无末尾换行，故 wc -l 显示 490、行数为 491）。

### 变更说明与提案

- [`v5.2-变更说明.md`](./v5.2-变更说明.md)
- [`v5.3-变更说明.md`](./v5.3-变更说明.md)
- [`v5.4-变更说明.md`](./v5.4-变更说明.md)
- [`v5.5-变更说明.md`](./v5.5-变更说明.md)
- [`v5.5-M2-phase1-proposal.md`](./v5.5-M2-phase1-proposal.md)
- [`v5.5-M2-batch2-proposal.md`](./v5.5-M2-batch2-proposal.md)
- v5.1 无独立变更说明，以文件本身为准。

## 分工

| 载体 | 角色 |
|---|---|
| [`PERSONA-CODELENS-V1.md`](../../PERSONA-CODELENS-V1.md) | 人格稿（「魂」）——配套使用，不替代手册 |
| [`CODELENS-EVOLUTION-PLAYBOOK-v4.1.md`](./CODELENS-EVOLUTION-PLAYBOOK-v4.1.md) | 现行流程手册（v4.1） |
| [`CAPABILITY-LEDGER.md`](../../CAPABILITY-LEDGER.md) | 能力账本（跨轮存量；新行八列口径，老行六列待 R11 迁移） |
| [`RSI-REVIEW-LOG-NEW.md`](../../RSI-REVIEW-LOG-NEW.md) | 逐轮执行流水 |

## 引用表说明（轮 68）

手册附录 A 的下游引用 `../prompt-book/README.md` 在入库前指向不存在的文件（目录本身缺失）。
按执行单 V4 口径「引用表不一致 → 修引用表，不改手册正文」：本 README 即补齐的引用落点，
手册正文保持逐字节原样。机检：`npm run check:doc-refs`（`scripts/check-doc-refs.mjs`，轮 68 新建）。

## 校验（sha256）

```
9fbd5615497df707b80034b4c9f656635cb4f2ee7c9d348ed9d7cfe2d8e47066  CODELENS-EVOLUTION-PLAYBOOK-v4.1.md
e88285b7f517aaa604b1c1e0d99a5787ca7439a48e25289a46f4e608a1d9901d  CODELENS-EVOLUTION-PLAYBOOK-v5.1.md
08caf2ab8904729c33dc97403942ecc43d2c4103670029c437902d6d9df4d874  CODELENS-EVOLUTION-PLAYBOOK-v5.2.md
c60ba5eaa910a697b0f5bfbe34d4f4d3114ba0f2d0af2809139f198838c80e25  CODELENS-EVOLUTION-PLAYBOOK-v5.3.md
bcc2937c3d69de303d7c17677744230a03c1b857de8161cf82e4eb4c98118b01  CODELENS-EVOLUTION-PLAYBOOK-v5.4.md
f72c4de2ae82eac0a239146cf25ddc112f417b2e947c3148b4bc8ca86bce1a0d  CODELENS-EVOLUTION-PLAYBOOK-v5.5.md
```
