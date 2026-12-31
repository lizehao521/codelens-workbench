# 轮 135 · backlog 收口（S1 轮次脚本退场 + S2 spawn 型判据负载假红）· 记录方直接处理

- 基线 `6bbfa24`（main，轮 134 M2 复核归档）。用户裁决：删除旧 worktree，并处理轮 134 遗留的两项 backlog（S1 / S2）。
- 本段为记录方直接维护，未派 CodeLens 实例；两项 backlog 均按「先量清依赖 → 小步提交 → 定向复跑 + 四闸」收口。

## ① S2：spawn 型判据负载态假红（R135-C1 · 提交 `92ca757`）

**问题形态**（轮 134 全量 final/final2 实见）：全量回归 12 片 × 3–4 并发时，判据测试里 `spawnSync` 起真闸子进程被 CPU 饿到子进程 timeout 或 vitest 全局 60s 超时，得到 `status === null`，断言 `expect(r.status).toBe(2)` 报「expected null to be 2」——这是**尺子没跑起来（UNEXEC）**，不是闸判了非 0。命中案件：
- `code-shape-ratchet.test.ts`「UNEXEC exit 2」用例（final 第 3 片，定向 15/15 绿、闸 PASS）；
- `check-change-forms.test.ts` F4（final2 唯一红，TestTimeoutError 60000ms，定向 7/7 绿）；
- 基线既有 3 条同族红：`check-change-forms-f57`（F5 矩阵期望 1 得 null）、`repro-manifest-closed`（反向探针期望 0 得 null）、`dispatch-timeout-coupling`（早打 stdout 丢失）。

**做法**：
- 新增 `server/tests/helpers/spawn-retry.ts`（`runWithNullRetry` + `spawnGateSync`）：
  - 真实退出码（含非 0）**一次即回、绝不重试**；判据语义一字未放宽；
  - 仅 `status === null` 且非 spawn 自身失败（ENOENT / EACCES / E2BIG，`errorCode !== 'ETIMEDOUT'`）时按 2 倍 timeout 重试（默认 2 次），第 i 次 timeout = base × 2^(i-1)；
  - 全部被掐断才返回 null，并在 stderr 追加 `[gate-spawn] … UNEXEC（尺子没跑起来），不是判据失败` 诊断，不冒充判据红。
- 接入 5 个案件文件：
  - `code-shape-ratchet.test.ts`：`runCli` 与相对 `--root` 直跑改走 `spawnGateSync`；子进程 timeout 30s→45s（重试 90s），用例上限统一 `TEST_T=240s`；
  - `check-change-forms.test.ts`：`run` 改走辅助；用例上限 240s，F4（多次 spawn + git）单独 360s；
  - `check-change-forms-f57.test.ts`：`runIn` 改走辅助；用例上限 240s（F5 矩阵单例最多 9 次 spawn）；
  - `repro-manifest-closed.test.ts`：两处 CLI spawn 改走辅助；用例上限 180s；
  - `dispatch-timeout-coupling.test.ts`：`captureRealTimeout` 探针子进程 sleep 2s→10s、首跑 timeout 700ms→1500ms；若 stdout 无 `EARLY_STDOUT_LINE`（启动还没跑起来就被掐，负载态）按 2 倍 timeout 重试最多 3 次，只有拿到早打行后的掐断才作平台语义证据；两条探针用例显式 120s。
- 新判据 `server/tests/scripts/spawn-retry.test.ts`（6 例）：真实非 0 码一次即回不重试、`null` 后放大 timeout 重试成功、全掐断带 `[gate-spawn]` UNEXEC 诊断、ENOENT 不重试、真进程 exit 3 一次即回、真进程挂起被掐断后如实报 null（timeouts [300,600]）。

**读数**：定向 6 文件（spawn-retry / code-shape-ratchet / check-change-forms / check-change-forms-f57 / repro-manifest-closed / dispatch-timeout-coupling）**61 passed (61)**，39.0s；`check-change-forms --base=6bbfa24` F4「本次无 src 改动」PASS；四闸 PASS（value 6/6、file-size 无越线、change-forms 8/8、code-shape 686 文件 / 违规 0）。

## ② S1：224 个入库轮次脚本退场（R135-C2 · 提交 `3ccc61f` + `b9506d7`）

**量清依赖**（删前核对）：
- `git ls-files 'server/scripts/_r*.mjs'` = **224 个 / 467,311B**（与轮 134 账本 224 个 / 456KB 相符，轮 87–120 的探针/汇总/清理脚本）。
- 运行期依赖为 0：`server/src`、`server/tests` 对 `server/scripts/_r*.mjs` 无 import / readFileSync / spawn 引用；`server/scripts` 其它脚本也不引用它们。测试/源码里的 `_rNN_*.mjs` 字样均为历史注释；`docs/review/_r*.mjs` 探针脚本是另一套文件（保留不动，测试夹具 `probe-root-anchor` 等继续使用）。
- 锁定面已清点：`.self-upgrade/baseline.json` 的 `protected` 含 224 条 `scripts/_r*` 指纹；`docs/review` 45 份文档提及 `scripts/_r…`，其中 42 份写的是 `server/scripts/_r…`（属历史流水文本引用，不阻断闸）。

**做法**：
1. `git rm --quiet -- 'server/scripts/_r*.mjs'` 一次退场 224 个文件（提交 `3ccc61f`）；`server/scripts` 剩 35 个条目（正式闸/服务脚本 + `lib/`），历史取证仍可经 git 取回：`git show 92ca757:server/scripts/_rNN_xxx.mjs`。
2. 重锚 `.self-upgrade/baseline.json`（提交 `b9506d7`）：`node scripts/check-self-upgrade.mjs --baseline` → `protected` **1123 → 914**（删 224 条脚本 + 吸收轮 130–134 新增/改动文件 15 件）；`scripts/_r*` 条目 **224 → 0**；`preexistingDirty` 由 3 项归空（基线是 12-30 旧快照，已同时陈旧，本次一并重锚）。
3. 基线闸复核：`check-self-upgrade` 受保护路径零改动（914/914）、判据指纹未变 `ee70413c818b…`、判据自证通过、`tsc --noEmit` 通过、判据 `fs-read-observation` 通过；「靶子未被改动」FAIL 属非升级场景的预期读数（本次不是一次升级派单）。
4. 附带清理 worktree：`git worktree remove --force` 删除 `codelens-wt-a`（rsi-a @ 05fc746）与 `codelens-wt-b`（rsi-b @ a14428c），两者 HEAD 均为 main 祖先；`.capy` 下 prunable 记录由 `git worktree prune` 清掉；`wt-a` 两个未跟踪运行日志先备份到 `.tmp-r134/wt-a-backup/`（service-audit.jsonl / write-scope-reject.jsonl，均为运行态流水）；本地分支 `rsi-a` / `rsi-b` 保留（已合并，可另行删除）。清理 worktree 时误删符号链接的风险已规避：`client/node_modules`、`server/node_modules` 是指向主仓库 node_modules 的符号链接，只删链接本身与空目录，主仓库 node_modules 413 项完好。

**读数**：
- 定向 18 文件（历史引用涉及面：mark-finished-stub-mapping / criteria-text-read-convention / probe-root-anchor / r122-dogfood-root / r124-probe-tighten-reason / r130* / r132* / file-size-ratchet-exempt-* / checkpoint-absolute-and-ledger-isolation / governance-* / rsi promote-* / finish-promote-wiring / check-self-upgrade-staged）**92 passed (92)**，31.7s；
- 四闸：value 6/6（28 条）、file-size 扫 1582 文件 / 0 越线（1804 − 224 + 2 新增）、change-forms 8/8、code-shape 686 文件 / 违规 0；
- `tsc --noEmit` server rc=0 / client rc=0。

## ③ 遗留与说明

- `docs/review` 下 42 处 `server/scripts/_r…` 历史流水引用未改写（历史事实不改写；文件删除后如需复现按 git 历史取回，见上）。
- 同目录 `docs/review/_r*.mjs` 探针脚本未动（仍在被 `probe-root-anchor` / `r124-probe-tighten-reason` 等测试夹具使用）。
- 本地分支 `rsi-a` / `rsi-b` 保留，未删；8080 实例（pid 162808）于 01:10 左右宿主重启时被杀，01:22 已重拉（pid 158588，tsx 直跑 src，`group/group`@magpie 3425，health ok / 32 tools / db ok / sandbox writable，日志 `server/logs/dual-r136-root-8080.log`）。
- S2 剩余：未在 12 片 × 3 并发下做「复现负载失败 → 自动重试转绿」的实战复现（本轮以定向 + 辅助单测钉口径）。
- **全量回归（12 片）UNEXEC**：01:10–01:13 两次启动（r135b / r135d）均被宿主重启打断——8080 与跑器同刻被杀、分片读数不完整（r135b 7 文件 / 61 用例作废；r135d 仅 2 文件 / 20 用例且其中 16 条为宿主重启窗口内子进程异常码 5），两轮均不作为读数。宿主重启后复核：受波及的 `check-change-forms-f57` / `check-doc-figures` + `spawn-retry` 三文件 **26/26** 绿（20.9s）；轮 135 验收证据 = 定向 61/61 + 92/92 + 四闸 + tsc，全量读数由下一轮开工基线补。
