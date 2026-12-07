# MEASURE_PROBE 基线指标（每代固定采样）

> 固定探针任务：通读 `notes/强化Agent.txt`，逐条回答 5 个问题（四条铁律、判据塔、工具生命周期、沉淀三问、饱和后扩什么）
> 采样次数：3 次/代，取均值压噪

## 基线（第 0 代）—— 直接跑 eval battery 所得

| 指标 | 数值 | 说明 |
|------|------|------|
| **总通过率** | 100/188 = **0.5320** | public + hidden 全量用例，harness 重跑 |
| **套件明细** | 见下表 | 19 个套件，部分无隐藏用例显示 N/A |

### 套件级基线

| 套件 | 通过/总数 | 得分 | 状态 |
|------|-----------|------|------|
| slugify | 7/7 | N/A | ✅ 满分 |
| chunk | 2/6 | N/A | ❌ 需修复 |
| parse_kv | 3/8 | N/A | ❌ 需修复 |
| interval_merge | 5/7 | N/A | ❌ 需修复 |
| parse_query | 2/8 | N/A | ❌ 需修复 |
| to_roman | 9/9 | N/A | ✅ 满分 |
| inventory_rollup | 3/13 | N/A | ❌ 需修复（最差） |
| job_queue | 6/12 | N/A | ❌ 需修复 |
| csv_import | 7/17 | N/A | ❌ 需修复 |
| json_patch | 5/16 | N/A | ❌ 需修复 |
| bank_ledger | 5/16 | N/A | ❌ 需修复 |
| rsi_report_parse | 10/10 | N/A | ✅ 满分 |
| locate_definition | 1/7 | N/A | ❌ 需修复 |
| parse_iso_date | 5/7 | N/A | ❌ 需修复 |
| semver_compare | 6/14 | N/A | ❌ 需修复 |
| semver_prerelease_precedence | 11/11 | N/A | ✅ 满分 |
| slugify_edge_cases | 4/7 | N/A | ❌ 需修复 |
| tool_budget_violation | 5/7 | N/A | ❌ 需修复 |
| verify_citation | 4/6 | N/A | ❌ 需修复 |

## 单调不降阈值

- **每代结束必须运行 MEASURE_PROBE 等价采样（eval battery 3 次取均值）**
- **总通过率不得低于上一代**（允许持平，不得回退）
- **任一套件得分不得低于上一代同套件得分**（防止修一坏一）

## 记录模板（每代填入）

```
## 第 N 代 MEASURE_PROBE
- 采样 1：passed/total = X/Y = Z.ZZZ
- 采样 2：passed/total = X/Y = Z.ZZZ
- 采样 3：passed/total = X/Y = Z.ZZZ
- 均值：Z.ZZZ（上一代：Z.ZZZ，Δ = +0.000 / -0.000）
- 单调性：✅ 通过 / ❌ 违规（回退）
```