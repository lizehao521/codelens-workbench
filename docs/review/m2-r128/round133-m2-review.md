# 轮 133（R133-C1 / C2）M2 只读对抗复核 · 记录方

> 范围：`7a1cf76` → `50048ec`（R133-C1）→ `02b59b2`（R133-C2）。
> 方式：只读复核 + 复跑取证；不改判据、不动断言语义、不抬 ceiling。

## 结论

**通过。P0=0 / P1=0 / P2=1（报告措辞与实跑不符，已修文档表述）/ P3=2（只记录）。**

## 核对项

| 项 | 复核动作 | 结果 |
|---|---|---|
| 提交边界 | `git show --stat` 两笔 | C1 = 3 文档（ledger/round133/value-check）；C2 = `.gitattributes` +10 行。无夹带、无 amend `7a1cf76` |
| 断言/判据 | 读两笔 diff | 零断言改动、零 skip、无 loosened check；C2 只补 git 属性 |
| `.gitattributes` 生效 | `git check-attr text eol -- <3 文件>` | 三份均 `text: set` / `eol: lf` |
| 字节一致性 | `wc -c` | 6024 / 6024 / 34071，与 D0 钉死值及 blob 一致；本树 `git status` 干净（未被判改） |
| C2 组测试 | 复跑 6 文件（merged-entry / persona / version-ssot / playbook-injection / check-defects / check-doc-refs） | **6 文件 / 49 用例 / 49 passed**（15.97s） |
| C1 组测试 | 复跑 11 文件（任务单 9 + write-occupancy-executor / .test / e2e） | **11 文件 / 48 用例 / 48 passed**（34.11s） |
| C1 根因证据 | 只读看 `%TEMP%\codebuddy-safe-delete-bulk`：`state.json` 形如 `{"requests":{"call_...":{"count":1}}}`；`signal-call_00_CmS7…json` 载荷 `{"count":50,"threshold":50,"scope":"turn","targets":["…codelens-wt-a\\server\\fs-read-default-lAV4vR"],"targetCount":1}` | 与报告描述一致：受害者目录自身删 1 个，计数来自宿主 turn 累计 |
| 三闸 | `check-value` / `check-file-size` / `check-change-forms --base=7a1cf76` | value PASS 6/6、file-size PASS（0 越线）、change-forms PASS 8/8（F3/F6/F7 SKIP 因 0 src / 无变更单行） |
| round133 / ledger / value-check 落盘 | 读文 | 三处均含 R133-C1/C2；value-check 追加 2 条，字段齐（round/type/alt_cost∈零低高/who_uses/calls_30d/alt_cost_reason/verdict/recheck_date/exempt:false） |

## P2（已修，文档表述）

1. **「同进程」表述与实跑不符**：`round133-rsi-round.md` 原写 C1「同一 vitest 进程 11 文件 48/48」，但 vitest 默认 isolate 按文件各起 worker——实跑输出与记录方复跑均打印 `11 workers spawned`（会话答案正文里模型自己也注意到了这点，但落盘仍写「同进程」）。已订正为「同一 vitest 命令批量实跑（每文件 1 worker）」，并补注结论依据为 `state.json` 证据 + 通道 env 为空，而非「同进程不累计」的负结果。同步改 `ledger-rounds.md`、`value-check.json` 的 R133-C1 标题。**不影响 C1「零代码改动」的结论**。

## P3（只记录，不改）

1. `check-change-forms --base=7a1cf76` 的 **F3 SKIP**（新增行无双清单对账表里的变更单）；F3 因 base 之后没有对账表新增行而判「无变更单」——非 Fail 属结构缺口，下轮可在双清单/对账表落 R133 行（模型已在收口正文列为 backlog）。
2. C1 价值台账 `type:"修复"` 但零代码改动（交付物为诊断证据）：过闸且含义可接受，保留。
3. 旧工作树 `codelens-wt-a` 仍是 CRLF 检出态（persona 6134B）：不在本轮范围，拉取 `02b59b2` 后需 `git add --renormalize .` 才回 LF；未动 wt-a。

## 未跑

- 未跑 server 全量（`test:acceptance` 超 600s，任务单明令禁止）；未跑 fresh clone 红复现（`git check-attr` + blob/工作树字节一致 + 模型 clone 取证已覆盖，记录方未重复 clone）。
- server `tsc --noEmit`：模型收口报 0 错，记录方本轮未重跑（本轮改动仅 .md/.json/.gitattributes，无 src/ts 变化）。
