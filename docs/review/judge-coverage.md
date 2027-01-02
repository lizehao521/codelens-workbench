# R149-C2 · H5 判据塔覆盖率实测报告

> 只读派生报告：由 `node scripts/judge-coverage.mjs` 生成；`node scripts/judge-coverage.mjs --check` 用覆盖率原始产物复算读数并逐字节校验本文件。

## 1. 口径与阈值

- 分母：`server/src/services/judge/**` 源码，实测 **24** 个文件；行基数 **1049**，语句基数 **1204**，函数基数 **242**，分支基数 **941**。
- 工具：`@vitest/coverage-v8`（provider=v8，reporter=json-summary + json）；阈值 **95%**（行覆盖率，不改口径）。
- 实测所用测试范围：限定为 judge 直接相关测试集 **21** 个文件（`judge-api.test.ts`、`judge-baseline-verdict.test.ts`、`judge-canary.test.ts`、`judge-criteria.test.ts`、`judge-deep-api.test.ts`、`judge-deep.test.ts`、`judge-evidence-run-scope.test.ts`、`judge-insight.test.ts`、`judge-layer-coverage.test.ts`、`judge-lint.test.ts`、`judge-policy-loop.test.ts`、`judge-red-team.test.ts`、`judge-replay.test.ts`、`judge-semantic.test.ts`、`judge-service.test.ts`、`judge-stats.test.ts`、`phase-criteria-h5.test.ts`、`plan-admission-criterion.test.ts`、`probe-rubric.test.ts`、`red-team.test.ts`、`rsi-suite-floor.test.ts`）。
  理由：这些文件直接覆盖 `server/src/services/judge/**` 的判据 / 深度评估 / 回放 / 红队 / 统计等模块；全量 server 套件（162 文件级）耗时更长且与全量回归重复，本轮按「限定判据塔相关测试集」口径实测并如实标注。
- 耗时：vitest 实跑 **31.2s**（Test Files 21 passed (21) · Tests 247 passed (247)）；Node v24.13.0，vitest 5.1.2，coverage-v8 5.1.2；实测时间 2027-01-02T03:46:13.040Z。

## 2. 阈值判定与读数

- 整体行覆盖率：**86.55%**（908/1049）→ 阈值 95% 判定：**未达标（差 8.45 个百分点）**。
- 语句覆盖率 84.13%（1013/1204）；函数覆盖率 83.05%；分支覆盖率 68.43%。

| 文件 | 行覆盖 | 行% | 语句 | 语句% | 函数% |
| --- | --- | --- | --- | --- | --- |
| `canary.ts` | 45/45 | 100% | 58/58 | 100% | 100% |
| `criteria.ts` | 60/63 | 95.23% | 65/69 | 94.2% | 100% |
| `deep-assessor.ts` | 93/108 | 86.11% | 97/116 | 83.62% | 100% |
| `eval-rate.ts` | 42/50 | 84% | 53/62 | 85.48% | 72.72% |
| `insight.ts` | 42/46 | 91.3% | 43/47 | 91.48% | 85.71% |
| `judge.contract.ts` | 10/11 | 90.9% | 11/13 | 84.61% | 100% |
| `judge.deep-run.ts` | 46/46 | 100% | 49/52 | 94.23% | 100% |
| `judge.deep-target.ts` | 25/31 | 80.64% | 25/31 | 80.64% | 100% |
| `judge.deep.ts` | 3/3 | 100% | 4/4 | 100% | 100% |
| `judge.evidence.ts` | 26/34 | 76.47% | 26/34 | 76.47% | 100% |
| `judge.service.ts` | 85/101 | 84.15% | 86/102 | 84.31% | 88.88% |
| `judge.tower.ts` | 13/13 | 100% | 15/15 | 100% | 100% |
| `phase-criteria.ts` | 0/2 | 0% | 0/2 | 0% | 100% |
| `plan-admission-criterion.ts` | 6/6 | 100% | 6/6 | 100% | 100% |
| `plan-admission-evidence.ts` | 3/14 | 21.42% | 4/19 | 21.05% | 33.33% |
| `probe-rubric.ts` | 11/11 | 100% | 14/14 | 100% | 100% |
| `red-team.ts` | 39/39 | 100% | 45/45 | 100% | 100% |
| `replay.ts` | 65/74 | 87.83% | 73/87 | 83.9% | 100% |
| `semantic.ts` | 71/72 | 98.61% | 81/82 | 98.78% | 91.66% |
| `snapshot-codec.ts` | 11/11 | 100% | 12/12 | 100% | 100% |
| `stats.ts` | 74/74 | 100% | 84/86 | 97.67% | 100% |
| `summarize.ts` | 62/62 | 100% | 74/74 | 100% | 100% |
| `tool-discipline.ts` | 66/123 | 53.65% | 75/161 | 46.58% | 38.46% |
| `types.ts` | 10/10 | 100% | 13/13 | 100% | 100% |

## 3. 缺口清单（行覆盖率 < 95% 的文件 / 未覆盖语句起始行）

| 文件 | 行覆盖 | 行% | 未覆盖语句起始行 |
| --- | --- | --- | --- |
| `phase-criteria.ts` | 0/2 | 0% | 33, 67 |
| `plan-admission-evidence.ts` | 3/14 | 21.42% | 38-40, 47-51, 65-67 |
| `tool-discipline.ts` | 66/123 | 53.65% | 50, 92-93, 97, 99, 103, 109-110, 115-120, 122-123, 126, 168-169, 171-172, 174, 213-215, 223-224, 227, 242-243, 245-246, 248-251, 253-254, 256-258, 266, 270-271, 273, 316-318, 325-326, 348-351, 353, 355-356, 358-361, 375, 386, 417 |
| `judge.evidence.ts` | 26/34 | 76.47% | 76-79, 81-83, 88 |
| `judge.deep-target.ts` | 25/31 | 80.64% | 78, 87, 144-145, 152, 164 |
| `eval-rate.ts` | 42/50 | 84% | 56, 155-157, 177-179, 181, 195 |
| `judge.service.ts` | 85/101 | 84.15% | 285, 337, 359, 385, 403, 406, 415, 457-459, 482, 486, 495, 517, 528, 535 |
| `deep-assessor.ts` | 93/108 | 86.11% | 192-193, 198, 202-203, 250, 259, 265, 270, 287, 332-333, 335-336, 338-339, 341, 395, 460 |
| `replay.ts` | 65/74 | 87.83% | 141, 251, 262, 296-297, 304, 308, 319, 330, 335, 338-340, 344 |
| `judge.contract.ts` | 10/11 | 90.9% | 32, 38 |
| `insight.ts` | 42/46 | 91.3% | 160-161, 171, 202 |

> 未覆盖行清单口径：v8 statementMap 中命中次数为 0 的语句 start.line（去重后压缩为区间）。

## 4. v5.2 H5 原文口径对照（关键路径 6 环节）

原文：关键路径 6 环节（派单 / 判据 / 闸门 / 账本 / 调度 / 工具调用）各有 ≥1 条可执行判据 + 1 个 smoke。

| 环节 | 判据文件（用例声明数） | smoke 文件 | 判据判定 | smoke 判定 |
| --- | --- | --- | --- | --- |
| 派单 | `author-precheck.test.ts` (7 例) | `tools/rsi-exec.smoke.test.ts` | 达标 | 达标（静态） |
| 判据 | `judge-criteria.test.ts` (23 例) | `tools/eval-run.smoke.test.ts` | 达标 | 达标（静态） |
| 闸门 | `executor-scope-kind.test.ts` (7 例) | `tools/fs-write.smoke.test.ts` | 达标 | 达标（静态） |
| 账本 | `rsi-ledger-verify.test.ts` (16 例) | `tools/agent-verify.smoke.test.ts` | 达标 | 达标（静态） |
| 调度 | `self-upgrade/rsi-scheduler-async-trigger.test.ts` (3 例) | `tools/eval-propose.smoke.test.ts` | 达标 | 达标（静态） |
| 工具调用 | `tools/sys-exec.smoke.test.ts` (1 例) | `tools/code-review.smoke.test.ts` | 达标 | 达标（静态） |

- 可复算统计：环节齐全 **6/6**；判据达标 **6/6**；smoke 声明与文件存在达标 **6/6**。
- 口径：解析官方载体 server/src/services/judge/phase-criteria.ts（不导出符号，由 tests/phase-criteria-h5.test.ts 读文本核验）；用例声明数=源码 it(/test( 计数。smoke 本轮未实跑（scope 仅 judge 相关 21 文件），只验声明与文件存在性。
- 结论：六环节形态门槛（各有 ≥1 条可执行判据 + 1 个 smoke 且文件存在）**静态达标**（官方载体核验判据 `phase-criteria-h5.test.ts` 本轮在 scope 内实跑绿）；smoke 用例执行 **UNEXEC**（未跑）；**H5 终判未达标**：判据塔行覆盖率 86.55% < 95%（差 8.45pp）。

## 5. 机器可读读数（--check 复算对象）

<!-- judge-coverage:meta:start -->
```json
{
  "generatedAt": "2027-01-02T03:46:13.040Z",
  "durationSec": 31.2,
  "nodeVersion": "v24.13.0",
  "vitestVersion": "5.1.2",
  "coverageVersion": "5.1.2",
  "testSummary": "Test Files 21 passed (21) · Tests 247 passed (247)",
  "command": "node scripts/judge-coverage.mjs",
  "testFiles": [
    "tests/judge-api.test.ts",
    "tests/judge-baseline-verdict.test.ts",
    "tests/judge-canary.test.ts",
    "tests/judge-criteria.test.ts",
    "tests/judge-deep-api.test.ts",
    "tests/judge-deep.test.ts",
    "tests/judge-evidence-run-scope.test.ts",
    "tests/judge-insight.test.ts",
    "tests/judge-layer-coverage.test.ts",
    "tests/judge-lint.test.ts",
    "tests/judge-policy-loop.test.ts",
    "tests/judge-red-team.test.ts",
    "tests/judge-replay.test.ts",
    "tests/judge-semantic.test.ts",
    "tests/judge-service.test.ts",
    "tests/judge-stats.test.ts",
    "tests/phase-criteria-h5.test.ts",
    "tests/plan-admission-criterion.test.ts",
    "tests/probe-rubric.test.ts",
    "tests/red-team.test.ts",
    "tests/rsi-suite-floor.test.ts"
  ]
}
```
<!-- judge-coverage:meta:end -->

<!-- judge-coverage:readings:start -->
```json
{
  "threshold": 95,
  "fileCount": 24,
  "totals": {
    "lines": {
      "total": 1049,
      "covered": 908,
      "pct": 86.55
    },
    "statements": {
      "total": 1204,
      "covered": 1013,
      "pct": 84.13
    },
    "functions": {
      "total": 242,
      "covered": 201,
      "pct": 83.05
    },
    "branches": {
      "total": 941,
      "covered": 644,
      "pct": 68.43
    }
  },
  "verdict": {
    "threshold": 95,
    "pct": 86.55,
    "pass": false,
    "gapPp": 8.45
  },
  "files": [
    {
      "file": "server/src/services/judge/canary.ts",
      "lines": {
        "total": 45,
        "covered": 45,
        "pct": 100
      },
      "statements": {
        "total": 58,
        "covered": 58,
        "pct": 100
      },
      "functions": {
        "total": 22,
        "covered": 22,
        "pct": 100
      },
      "branches": {
        "total": 40,
        "covered": 39,
        "pct": 97.5
      }
    },
    {
      "file": "server/src/services/judge/criteria.ts",
      "lines": {
        "total": 63,
        "covered": 60,
        "pct": 95.23
      },
      "statements": {
        "total": 69,
        "covered": 65,
        "pct": 94.2
      },
      "functions": {
        "total": 17,
        "covered": 17,
        "pct": 100
      },
      "branches": {
        "total": 48,
        "covered": 38,
        "pct": 79.16
      }
    },
    {
      "file": "server/src/services/judge/deep-assessor.ts",
      "lines": {
        "total": 108,
        "covered": 93,
        "pct": 86.11
      },
      "statements": {
        "total": 116,
        "covered": 97,
        "pct": 83.62
      },
      "functions": {
        "total": 15,
        "covered": 15,
        "pct": 100
      },
      "branches": {
        "total": 92,
        "covered": 58,
        "pct": 63.04
      }
    },
    {
      "file": "server/src/services/judge/eval-rate.ts",
      "lines": {
        "total": 50,
        "covered": 42,
        "pct": 84
      },
      "statements": {
        "total": 62,
        "covered": 53,
        "pct": 85.48
      },
      "functions": {
        "total": 11,
        "covered": 8,
        "pct": 72.72
      },
      "branches": {
        "total": 50,
        "covered": 35,
        "pct": 70
      }
    },
    {
      "file": "server/src/services/judge/insight.ts",
      "lines": {
        "total": 46,
        "covered": 42,
        "pct": 91.3
      },
      "statements": {
        "total": 47,
        "covered": 43,
        "pct": 91.48
      },
      "functions": {
        "total": 7,
        "covered": 6,
        "pct": 85.71
      },
      "branches": {
        "total": 36,
        "covered": 26,
        "pct": 72.22
      }
    },
    {
      "file": "server/src/services/judge/judge.contract.ts",
      "lines": {
        "total": 11,
        "covered": 10,
        "pct": 90.9
      },
      "statements": {
        "total": 13,
        "covered": 11,
        "pct": 84.61
      },
      "functions": {
        "total": 5,
        "covered": 5,
        "pct": 100
      },
      "branches": {
        "total": 6,
        "covered": 5,
        "pct": 83.33
      }
    },
    {
      "file": "server/src/services/judge/judge.deep-run.ts",
      "lines": {
        "total": 46,
        "covered": 46,
        "pct": 100
      },
      "statements": {
        "total": 52,
        "covered": 49,
        "pct": 94.23
      },
      "functions": {
        "total": 9,
        "covered": 9,
        "pct": 100
      },
      "branches": {
        "total": 53,
        "covered": 38,
        "pct": 71.69
      }
    },
    {
      "file": "server/src/services/judge/judge.deep-target.ts",
      "lines": {
        "total": 31,
        "covered": 25,
        "pct": 80.64
      },
      "statements": {
        "total": 31,
        "covered": 25,
        "pct": 80.64
      },
      "functions": {
        "total": 2,
        "covered": 2,
        "pct": 100
      },
      "branches": {
        "total": 69,
        "covered": 32,
        "pct": 46.37
      }
    },
    {
      "file": "server/src/services/judge/judge.deep.ts",
      "lines": {
        "total": 3,
        "covered": 3,
        "pct": 100
      },
      "statements": {
        "total": 4,
        "covered": 4,
        "pct": 100
      },
      "functions": {
        "total": 1,
        "covered": 1,
        "pct": 100
      },
      "branches": {
        "total": 2,
        "covered": 2,
        "pct": 100
      }
    },
    {
      "file": "server/src/services/judge/judge.evidence.ts",
      "lines": {
        "total": 34,
        "covered": 26,
        "pct": 76.47
      },
      "statements": {
        "total": 34,
        "covered": 26,
        "pct": 76.47
      },
      "functions": {
        "total": 8,
        "covered": 8,
        "pct": 100
      },
      "branches": {
        "total": 39,
        "covered": 30,
        "pct": 76.92
      }
    },
    {
      "file": "server/src/services/judge/judge.service.ts",
      "lines": {
        "total": 101,
        "covered": 85,
        "pct": 84.15
      },
      "statements": {
        "total": 102,
        "covered": 86,
        "pct": 84.31
      },
      "functions": {
        "total": 18,
        "covered": 16,
        "pct": 88.88
      },
      "branches": {
        "total": 93,
        "covered": 44,
        "pct": 47.31
      }
    },
    {
      "file": "server/src/services/judge/judge.tower.ts",
      "lines": {
        "total": 13,
        "covered": 13,
        "pct": 100
      },
      "statements": {
        "total": 15,
        "covered": 15,
        "pct": 100
      },
      "functions": {
        "total": 3,
        "covered": 3,
        "pct": 100
      },
      "branches": {
        "total": 12,
        "covered": 10,
        "pct": 83.33
      }
    },
    {
      "file": "server/src/services/judge/phase-criteria.ts",
      "lines": {
        "total": 2,
        "covered": 0,
        "pct": 0
      },
      "statements": {
        "total": 2,
        "covered": 0,
        "pct": 0
      },
      "functions": {
        "total": 0,
        "covered": 0,
        "pct": 100
      },
      "branches": {
        "total": 0,
        "covered": 0,
        "pct": 100
      }
    },
    {
      "file": "server/src/services/judge/plan-admission-criterion.ts",
      "lines": {
        "total": 6,
        "covered": 6,
        "pct": 100
      },
      "statements": {
        "total": 6,
        "covered": 6,
        "pct": 100
      },
      "functions": {
        "total": 1,
        "covered": 1,
        "pct": 100
      },
      "branches": {
        "total": 4,
        "covered": 4,
        "pct": 100
      }
    },
    {
      "file": "server/src/services/judge/plan-admission-evidence.ts",
      "lines": {
        "total": 14,
        "covered": 3,
        "pct": 21.42
      },
      "statements": {
        "total": 19,
        "covered": 4,
        "pct": 21.05
      },
      "functions": {
        "total": 3,
        "covered": 1,
        "pct": 33.33
      },
      "branches": {
        "total": 14,
        "covered": 1,
        "pct": 7.14
      }
    },
    {
      "file": "server/src/services/judge/probe-rubric.ts",
      "lines": {
        "total": 11,
        "covered": 11,
        "pct": 100
      },
      "statements": {
        "total": 14,
        "covered": 14,
        "pct": 100
      },
      "functions": {
        "total": 3,
        "covered": 3,
        "pct": 100
      },
      "branches": {
        "total": 4,
        "covered": 4,
        "pct": 100
      }
    },
    {
      "file": "server/src/services/judge/red-team.ts",
      "lines": {
        "total": 39,
        "covered": 39,
        "pct": 100
      },
      "statements": {
        "total": 45,
        "covered": 45,
        "pct": 100
      },
      "functions": {
        "total": 10,
        "covered": 10,
        "pct": 100
      },
      "branches": {
        "total": 18,
        "covered": 17,
        "pct": 94.44
      }
    },
    {
      "file": "server/src/services/judge/replay.ts",
      "lines": {
        "total": 74,
        "covered": 65,
        "pct": 87.83
      },
      "statements": {
        "total": 87,
        "covered": 73,
        "pct": 83.9
      },
      "functions": {
        "total": 14,
        "covered": 14,
        "pct": 100
      },
      "branches": {
        "total": 78,
        "covered": 60,
        "pct": 76.92
      }
    },
    {
      "file": "server/src/services/judge/semantic.ts",
      "lines": {
        "total": 72,
        "covered": 71,
        "pct": 98.61
      },
      "statements": {
        "total": 82,
        "covered": 81,
        "pct": 98.78
      },
      "functions": {
        "total": 12,
        "covered": 11,
        "pct": 91.66
      },
      "branches": {
        "total": 76,
        "covered": 66,
        "pct": 86.84
      }
    },
    {
      "file": "server/src/services/judge/snapshot-codec.ts",
      "lines": {
        "total": 11,
        "covered": 11,
        "pct": 100
      },
      "statements": {
        "total": 12,
        "covered": 12,
        "pct": 100
      },
      "functions": {
        "total": 2,
        "covered": 2,
        "pct": 100
      },
      "branches": {
        "total": 6,
        "covered": 6,
        "pct": 100
      }
    },
    {
      "file": "server/src/services/judge/stats.ts",
      "lines": {
        "total": 74,
        "covered": 74,
        "pct": 100
      },
      "statements": {
        "total": 86,
        "covered": 84,
        "pct": 97.67
      },
      "functions": {
        "total": 6,
        "covered": 6,
        "pct": 100
      },
      "branches": {
        "total": 55,
        "covered": 51,
        "pct": 92.72
      }
    },
    {
      "file": "server/src/services/judge/summarize.ts",
      "lines": {
        "total": 62,
        "covered": 62,
        "pct": 100
      },
      "statements": {
        "total": 74,
        "covered": 74,
        "pct": 100
      },
      "functions": {
        "total": 19,
        "covered": 19,
        "pct": 100
      },
      "branches": {
        "total": 44,
        "covered": 42,
        "pct": 95.45
      }
    },
    {
      "file": "server/src/services/judge/tool-discipline.ts",
      "lines": {
        "total": 123,
        "covered": 66,
        "pct": 53.65
      },
      "statements": {
        "total": 161,
        "covered": 75,
        "pct": 46.58
      },
      "functions": {
        "total": 52,
        "covered": 20,
        "pct": 38.46
      },
      "branches": {
        "total": 90,
        "covered": 24,
        "pct": 26.66
      }
    },
    {
      "file": "server/src/services/judge/types.ts",
      "lines": {
        "total": 10,
        "covered": 10,
        "pct": 100
      },
      "statements": {
        "total": 13,
        "covered": 13,
        "pct": 100
      },
      "functions": {
        "total": 2,
        "covered": 2,
        "pct": 100
      },
      "branches": {
        "total": 12,
        "covered": 12,
        "pct": 100
      }
    }
  ],
  "gaps": [
    {
      "file": "server/src/services/judge/phase-criteria.ts",
      "linesPct": 0,
      "linesCovered": 0,
      "linesTotal": 2,
      "uncoveredRanges": "33, 67"
    },
    {
      "file": "server/src/services/judge/plan-admission-evidence.ts",
      "linesPct": 21.42,
      "linesCovered": 3,
      "linesTotal": 14,
      "uncoveredRanges": "38-40, 47-51, 65-67"
    },
    {
      "file": "server/src/services/judge/tool-discipline.ts",
      "linesPct": 53.65,
      "linesCovered": 66,
      "linesTotal": 123,
      "uncoveredRanges": "50, 92-93, 97, 99, 103, 109-110, 115-120, 122-123, 126, 168-169, 171-172, 174, 213-215, 223-224, 227, 242-243, 245-246, 248-251, 253-254, 256-258, 266, 270-271, 273, 316-318, 325-326, 348-351, 353, 355-356, 358-361, 375, 386, 417"
    },
    {
      "file": "server/src/services/judge/judge.evidence.ts",
      "linesPct": 76.47,
      "linesCovered": 26,
      "linesTotal": 34,
      "uncoveredRanges": "76-79, 81-83, 88"
    },
    {
      "file": "server/src/services/judge/judge.deep-target.ts",
      "linesPct": 80.64,
      "linesCovered": 25,
      "linesTotal": 31,
      "uncoveredRanges": "78, 87, 144-145, 152, 164"
    },
    {
      "file": "server/src/services/judge/eval-rate.ts",
      "linesPct": 84,
      "linesCovered": 42,
      "linesTotal": 50,
      "uncoveredRanges": "56, 155-157, 177-179, 181, 195"
    },
    {
      "file": "server/src/services/judge/judge.service.ts",
      "linesPct": 84.15,
      "linesCovered": 85,
      "linesTotal": 101,
      "uncoveredRanges": "285, 337, 359, 385, 403, 406, 415, 457-459, 482, 486, 495, 517, 528, 535"
    },
    {
      "file": "server/src/services/judge/deep-assessor.ts",
      "linesPct": 86.11,
      "linesCovered": 93,
      "linesTotal": 108,
      "uncoveredRanges": "192-193, 198, 202-203, 250, 259, 265, 270, 287, 332-333, 335-336, 338-339, 341, 395, 460"
    },
    {
      "file": "server/src/services/judge/replay.ts",
      "linesPct": 87.83,
      "linesCovered": 65,
      "linesTotal": 74,
      "uncoveredRanges": "141, 251, 262, 296-297, 304, 308, 319, 330, 335, 338-340, 344"
    },
    {
      "file": "server/src/services/judge/judge.contract.ts",
      "linesPct": 90.9,
      "linesCovered": 10,
      "linesTotal": 11,
      "uncoveredRanges": "32, 38"
    },
    {
      "file": "server/src/services/judge/insight.ts",
      "linesPct": 91.3,
      "linesCovered": 42,
      "linesTotal": 46,
      "uncoveredRanges": "160-161, 171, 202"
    }
  ],
  "uncovered": [
    {
      "file": "server/src/services/judge/criteria.ts",
      "statementsUncovered": 4,
      "lines": [
        43,
        122,
        123,
        125
      ],
      "ranges": "43, 122-123, 125"
    },
    {
      "file": "server/src/services/judge/deep-assessor.ts",
      "statementsUncovered": 19,
      "lines": [
        192,
        193,
        198,
        202,
        203,
        250,
        259,
        265,
        270,
        287,
        332,
        333,
        335,
        336,
        338,
        339,
        341,
        395,
        460
      ],
      "ranges": "192-193, 198, 202-203, 250, 259, 265, 270, 287, 332-333, 335-336, 338-339, 341, 395, 460"
    },
    {
      "file": "server/src/services/judge/eval-rate.ts",
      "statementsUncovered": 9,
      "lines": [
        56,
        155,
        156,
        157,
        177,
        178,
        179,
        181,
        195
      ],
      "ranges": "56, 155-157, 177-179, 181, 195"
    },
    {
      "file": "server/src/services/judge/insight.ts",
      "statementsUncovered": 4,
      "lines": [
        160,
        161,
        171,
        202
      ],
      "ranges": "160-161, 171, 202"
    },
    {
      "file": "server/src/services/judge/judge.contract.ts",
      "statementsUncovered": 2,
      "lines": [
        32,
        38
      ],
      "ranges": "32, 38"
    },
    {
      "file": "server/src/services/judge/judge.deep-run.ts",
      "statementsUncovered": 3,
      "lines": [
        253,
        255,
        256
      ],
      "ranges": "253, 255-256"
    },
    {
      "file": "server/src/services/judge/judge.deep-target.ts",
      "statementsUncovered": 6,
      "lines": [
        78,
        87,
        144,
        145,
        152,
        164
      ],
      "ranges": "78, 87, 144-145, 152, 164"
    },
    {
      "file": "server/src/services/judge/judge.evidence.ts",
      "statementsUncovered": 8,
      "lines": [
        76,
        77,
        78,
        79,
        81,
        82,
        83,
        88
      ],
      "ranges": "76-79, 81-83, 88"
    },
    {
      "file": "server/src/services/judge/judge.service.ts",
      "statementsUncovered": 16,
      "lines": [
        285,
        337,
        359,
        385,
        403,
        406,
        415,
        457,
        458,
        459,
        482,
        486,
        495,
        517,
        528,
        535
      ],
      "ranges": "285, 337, 359, 385, 403, 406, 415, 457-459, 482, 486, 495, 517, 528, 535"
    },
    {
      "file": "server/src/services/judge/phase-criteria.ts",
      "statementsUncovered": 2,
      "lines": [
        33,
        67
      ],
      "ranges": "33, 67"
    },
    {
      "file": "server/src/services/judge/plan-admission-evidence.ts",
      "statementsUncovered": 11,
      "lines": [
        38,
        39,
        40,
        47,
        48,
        49,
        50,
        51,
        65,
        66,
        67
      ],
      "ranges": "38-40, 47-51, 65-67"
    },
    {
      "file": "server/src/services/judge/replay.ts",
      "statementsUncovered": 14,
      "lines": [
        141,
        251,
        262,
        296,
        297,
        304,
        308,
        319,
        330,
        335,
        338,
        339,
        340,
        344
      ],
      "ranges": "141, 251, 262, 296-297, 304, 308, 319, 330, 335, 338-340, 344"
    },
    {
      "file": "server/src/services/judge/semantic.ts",
      "statementsUncovered": 1,
      "lines": [
        243
      ],
      "ranges": "243"
    },
    {
      "file": "server/src/services/judge/stats.ts",
      "statementsUncovered": 2,
      "lines": [
        95,
        162
      ],
      "ranges": "95, 162"
    },
    {
      "file": "server/src/services/judge/tool-discipline.ts",
      "statementsUncovered": 64,
      "lines": [
        50,
        92,
        93,
        97,
        99,
        103,
        109,
        110,
        115,
        116,
        117,
        118,
        119,
        120,
        122,
        123,
        126,
        168,
        169,
        171,
        172,
        174,
        213,
        214,
        215,
        223,
        224,
        227,
        242,
        243,
        245,
        246,
        248,
        249,
        250,
        251,
        253,
        254,
        256,
        257,
        258,
        266,
        270,
        271,
        273,
        316,
        317,
        318,
        325,
        326,
        348,
        349,
        350,
        351,
        353,
        355,
        356,
        358,
        359,
        360,
        361,
        375,
        386,
        417
      ],
      "ranges": "50, 92-93, 97, 99, 103, 109-110, 115-120, 122-123, 126, 168-169, 171-172, 174, 213-215, 223-224, 227, 242-243, 245-246, 248-251, 253-254, 256-258, 266, 270-271, 273, 316-318, 325-326, 348-351, 353, 355-356, 358-361, 375, 386, 417"
    }
  ],
  "h5": {
    "note": "口径：解析官方载体 server/src/services/judge/phase-criteria.ts（不导出符号，由 tests/phase-criteria-h5.test.ts 读文本核验）；用例声明数=源码 it(/test( 计数。smoke 本轮未实跑（scope 仅 judge 相关 21 文件），只验声明与文件存在性。",
    "envs": [
      {
        "phase": "派单",
        "criteria": [
          {
            "path": "server/tests/author-precheck.test.ts",
            "exists": true,
            "cases": 7
          }
        ],
        "smoke": [
          {
            "path": "server/tests/tools/rsi-exec.smoke.test.ts",
            "exists": true,
            "cases": 1
          }
        ],
        "criterionOk": true,
        "smokeExists": true,
        "smokeStatus": "达标（静态存在性；本轮未实跑）"
      },
      {
        "phase": "判据",
        "criteria": [
          {
            "path": "server/tests/judge-criteria.test.ts",
            "exists": true,
            "cases": 23
          }
        ],
        "smoke": [
          {
            "path": "server/tests/tools/eval-run.smoke.test.ts",
            "exists": true,
            "cases": 1
          }
        ],
        "criterionOk": true,
        "smokeExists": true,
        "smokeStatus": "达标（静态存在性；本轮未实跑）"
      },
      {
        "phase": "闸门",
        "criteria": [
          {
            "path": "server/tests/executor-scope-kind.test.ts",
            "exists": true,
            "cases": 7
          }
        ],
        "smoke": [
          {
            "path": "server/tests/tools/fs-write.smoke.test.ts",
            "exists": true,
            "cases": 1
          }
        ],
        "criterionOk": true,
        "smokeExists": true,
        "smokeStatus": "达标（静态存在性；本轮未实跑）"
      },
      {
        "phase": "账本",
        "criteria": [
          {
            "path": "server/tests/rsi-ledger-verify.test.ts",
            "exists": true,
            "cases": 16
          }
        ],
        "smoke": [
          {
            "path": "server/tests/tools/agent-verify.smoke.test.ts",
            "exists": true,
            "cases": 1
          }
        ],
        "criterionOk": true,
        "smokeExists": true,
        "smokeStatus": "达标（静态存在性；本轮未实跑）"
      },
      {
        "phase": "调度",
        "criteria": [
          {
            "path": "server/tests/self-upgrade/rsi-scheduler-async-trigger.test.ts",
            "exists": true,
            "cases": 3
          }
        ],
        "smoke": [
          {
            "path": "server/tests/tools/eval-propose.smoke.test.ts",
            "exists": true,
            "cases": 1
          }
        ],
        "criterionOk": true,
        "smokeExists": true,
        "smokeStatus": "达标（静态存在性；本轮未实跑）"
      },
      {
        "phase": "工具调用",
        "criteria": [
          {
            "path": "server/tests/tools/sys-exec.smoke.test.ts",
            "exists": true,
            "cases": 1
          }
        ],
        "smoke": [
          {
            "path": "server/tests/tools/code-review.smoke.test.ts",
            "exists": true,
            "cases": 1
          }
        ],
        "criterionOk": true,
        "smokeExists": true,
        "smokeStatus": "达标（静态存在性；本轮未实跑）"
      }
    ],
    "phaseCount": 6,
    "criterionOkCount": 6,
    "smokeOkCount": 6,
    "allFilesExist": true
  }
}
```
<!-- judge-coverage:readings:end -->
