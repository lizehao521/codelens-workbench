# 提示词 v5.3「条款可判」变更记录（2027-01-02）

> 执行：豆包（主实例）｜MAL=D0s（`self-red`，未派生独立实例）｜对象：桌面 `codelens-双循环互审提示词-v5.2.md` → `codelens-双循环互审提示词-v5.3.md`
> 依据：`docs/review/prompt-v5.2-theme-direction-20270102.md`（主题方向 A · 条款可判 · `self-red` 81.2）
> 回滚点：`codelens-双循环互审提示词-v5.2.md.bak_20270102_A`（桌面，与 v5.2 逐字节同）

## 1. 改了什么（8 处 + §16 + 变更说明）

| # | 位置（v5.2 行号） | 改前 → 改后 | 依据 | 验收读数 |
|:--:|---|---|---|---|
| 1 | L1 / L7 文首 | 标题 v5.2 → v5.3；加「v5.3：条款可判」摘要 + 状态行（候选 · D0s） | 主题方向 §8-8 | 文首含「候选（D0s）」；「已复核」0 次 |
| 2 | L454 §14.1 H5 | 判据来源 `server/src/services/agent/` 判据注册表 → `server/src/services/judge/criteria.ts` + `phase-criteria.ts` | 诊断 A3 | 两文件 Test-Path 均 True；agent 目录 grep「判据注册表」0 命中 |
| 3 | §14.1 表 | 4 列 → 7 列（增 取数命令 / 产出 · 落点 / 复检点（截止））；表后加「读数现取」注 | 诊断 A1 | 5/5 行三列有值 |
| 4 | §14.2 表 | 增「取数命令 / 字段」列；注：跑不通记 UNEXEC，不猜数 | 诊断 A2 | 5/5 行有值 |
| 5 | §14.3 表下 | 加 2026-12-27 用户签字「预算无上限，总预算硬停不再适用」注 | 诊断 A5 | 与 `docs/evolution/EVOLUTION-STATUS.md` 一致（`signed_by=user`） |
| 6 | §14.5 表 | BUDGET / STATUS → `docs/evolution/`；gene-pool → `docs/evolution/gene-pool.md`；加「按 2027-01-02 仓库实况」注 | 诊断 A3 | 表内 5 条路径 `Test-Path` 5/5 为真 |
| 7 | §14.7.1 / .2 | 自检 H1–H5 须按 §14.1 命令现取；软收敛计数器 JSON 字段 `softConvergence` | 诊断 A1 / A2 | 字段 8 个：round / newCapabilities / criteriaPassRate / defectClosureRate / structureDebtNew / ledgerDrift / consecutiveRounds / brokenAt |
| 8 | L417 §12.2 | 「单阶段精读文件 ≤ 12」→「按 §0 口径（按模型窗口分档）」 | 诊断 A4 | 全篇 `≤6 / ≤12 / ≤24` 仅剩 §0 那一段（同一句 3 个数字） |
| 9 | 文末 | 新增 §16（16.1 硬门槛读数表 · 16.2 六道硬闸 → 机检映射）+「附：v5.3 变更说明」 | 诊断 A6 / §2.3 | §16.1 读数与 2027-01-02 报告逐项核对 |

## 2. 体量

| | 行 | 字节 | sha256-12 |
|---|---:|---:|---|
| v5.2（改前） | 590 | 39,233 | `6540a02ae7fa` |
| v5.3（改后） | 653 | 46,898 | `ba5aa8d9ad87` |

行集合差：v5.2 独有 19 行、v5.3 独有 59 行（8 块改动 + §16 + 变更说明）。

## 3. 验收判据逐条（来自主题方向报告 §8）

| # | 判据 | 期望 | 实测 | 结果 |
|:--:|---|---|---|---|
| 1 | 指针可达 | 5/5 | §14.5 表 5 路径 Test-Path 5/5 True；H5 两文件 True | PASS |
| 2 | 阈值唯一 | 上限数字只出现 1 处定义 | `≤6 / ≤12 / ≤24` 仅 §0 同一句 | PASS |
| 3 | H1–H5 每行三列齐 | 5/5 | 5/5 行有 取数命令 + 产出 + 复检点 | PASS |
| 4 | 与 2027-01-02 读数一致 | 一致 | §16.1 照抄 manual-todo-review §4.2；H5 改用 judge-coverage `--check` 实跑读数 | PASS（并记差异注：两份报告 H5 不同源） |
| 5 | 不出现「已复核」 | 0 | 0 | PASS |

追加实测：`node scripts/judge-coverage.mjs --check` → PASS「覆盖率读数一致：24 文件 · 行覆盖 95.32%（1000/1049）· 阈值 95% 判定 达标」（2027-01-02）。

## 4. 没做 / 待办

- **D2 未做**：未派生独立红队 + 蓝军实例 → 本稿仍是 `self-red` 候选；D2 通过前不得标 `final_fit`、不得入库。
- 未改仓库既有文件（只新增本条记录）；未 commit / 未 push。
- §14.2 里的取数命令是口径示例，未逐条实跑（只跑了 `judge-coverage --check` 一条）。
- 未动 prompt-book 两族稿（B 主题「单一真源」留给下一轮）。

## 5. 复算（PowerShell）

```powershell
(Get-Item  'C:\Users\Admin\Desktop\codelens-双循环互审提示词-v5.3.md').Length                         # 46898
(Get-FileHash 'C:\Users\Admin\Desktop\codelens-双循环互审提示词-v5.3.md' -Algorithm SHA256).Hash.Substring(0,12)  # ba5aa8d9ad87
(Get-FileHash 'C:\Users\Admin\Desktop\codelens-双循环互审提示词-v5.2.md' -Algorithm SHA256).Hash.Substring(0,12)  # 6540a02ae7fa
(Get-FileHash 'C:\Users\Admin\Desktop\codelens-双循环互审提示词-v5.2.md.bak_20270102_A' -Algorithm SHA256).Hash.Substring(0,12)  # 6540a02ae7fa
node scripts/judge-coverage.mjs --check   # PASS 95.32% ≥ 95% 达标
```
