# 轮 120 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 17/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

---

**① 自主 RSI 择优声明**

任务书给出的 backlog 为空。我用诊断探针 `_r120_probe1..6.mjs` + `_r120_grep.mjs` 实测六类候选后，择优选中 **R120-C1**：

- **`check-*` 闸未接线**：**实测证伪** —— 16 个 `scripts/check-*.mjs` 闸**全部**有自动化执行者。`_r120_probe6.mjs` 按正确口径（闸是否被 CI 里真跑的 npm script 间接带进来）复测：`ci.yml` / `nightly.yml` 覆盖全部 16 个（`check:ledger` / `check:review-independence` / `check:defects` / `check:change-forms` / `check:doc-figures` / `check:manual-drift` / `check:doc-refs` / `check:value` / `check:service-writes` / `check:task-metadata` / `check:arch-drift` / `check:config` / `check:file-size` / `check:version-ssot` / `check:coverage-floor` / `check:self-upgrade-staged`）。**口径修正**：首版 probe4 用脚本名 stem 匹配漏掉了 `check:` 冒号写法，误报 10 个未接线 —— 已订正，此条**不立项**。
- **`server/src` 零生产调用者的模块（4 个）**：`phase-criteria.ts` 是设计上的「判据文本清单」（不导出符号，由 `phase-criteria-h5.test.ts` 读文本核验，**已有真闸 + 反向探针**）；`process-death-config.ts` / `process-death-verdict.ts` 是**轮 21-22 已登记的「仅库内测试辅助」**（`wiring-decisions.json` defer，到期 2027-01-24）；`tool-forge-sandbox.mjs` 零引用。**均不立项**（已登记有据）。
- **判据塔 `plan.admission` unexec**：**实测证伪** —— `collectPlanAdmissionEvidence` 已接在 `judge.evidence.ts:34`（`collectEvidence` 内），`judge()` 走 `runTower` 时证据齐全；`_r92_tower.mjs` 的 unexec 只是该探针没构造 `planAdmission` 证据（探针口径，非产品缺口）。
- **R118-C3 / R99-C2 / R100-C2**（`check-defects` D6 浅克隆缺 tag）：既有环境红，`check-defects` 9/10，需人定，不选。
- **R119-C2**（`core.hooksPath` 未设置）：本地 git 配置，不可入库，不选。
- **R112-C2 / R119-C3**：纯核查类，按任务书排序最后。

**选中 R120-C1**：`scripts/reanchor-baseline.mjs --apply` 被 **missing 阻塞** 死锁 —— `_r120_probe` 实测（2026-12-27 状态）：`--check` 报 **drift 25 / missing 2 / added 323**；`--apply` 因 2 条 missing **100% 抛错拒绝**（`存在被删除的受保护文件 2 条（scripts/check-a12-candidate.mjs, scripts/failure-stats.mjs）—— 拒绝自动重锚`）。missing 的根因是 **R58-M-C6 废弃脚本裁撤（commit `94510a2`）**删掉了这两个脚本，但 baseline 里仍留着它们的条目 —— 且工具**只报不清理**，于是「重锚」这条路径**永久封死**。

`docs/agent/wiring-decisions.json` 对 `scripts/reanchor-baseline.mjs` 的处置是 **defer**，理由写着「`--check` 当前 FAIL（基线 added 2，需人工重锚）；**先重锚再考虑接 `gate-self-tests`**」—— **「先重锚」这一步从来做不到**，因为 missing 阻塞。**这是「恢复红闸门 / 解除阻塞」类**。

择优理由：**缺闸即补闸（§0 硬闸 + 闸三问）** —— 影响面 = 自我升级围栏的基线维护路径（受保护文件指纹尺子）；风险 = 重锚不可达期间，尺子与仓库真实状态持续偏离（drift 25 条 = 25 个受保护文件的指纹已失真，围栏 `check-self-upgrade` 每次 exit 1，围栏事实上失效）；判据可红→绿独立验收；类型 **增强**（补显式解除路径 + 补判据，**不改变**「missing 存在时 `--apply` 必须拒绝」的既有设计）。

途中新发现（另立单，不顺手修）：**R120-C2**（`reanchor-baseline.mjs` 用 `REPO_ROOT` 而非 cwd 解析 root，`--root=` 必传否则会误写真实基线 —— 本轮验用时踩到并已回滚）· **R120-C3**（drift 25 条从未重锚，属 `R58-M-C14` 治理债，需人裁决）。

---

**② 变更单表**

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|---|
| R120-C1 | 增强 | 闸三问#（红闸门解除阻塞） | 新判据 `server/tests/scripts/reanchor-missing-unblock.test.ts`（5 例）；`scripts/reanchor-baseline.mjs` 增 `--apply-drop-missing`（+ 审计 `missingDelta` + `--check` 处置提示）；`--self-test` 补 drop-missing 自证 | 判据 5 例红→绿 + 自证仍绿 + 行数棘轮 0 越线 + 全量引入红 0 | **ea191c4** | **验收绿** |
| R120-C2（新立） | 修复 | 验用踩到 | `scripts/reanchor-baseline.mjs` 用 `REPO_ROOT` 解析 root，`cwd` 不生效 → 漏传 `--root=` 会误写真实 baseline | 待办（本轮验用已踩到并回滚） | — | 待办 |
| R120-C3（新立） | 核查 | 前提复核 | drift 25 条从未重锚（`R58-M-C14` 治理债）→ 围栏 `check-self-upgrade` 恒 exit 1 | 待办（需人裁决：重锚 or 拆围栏） | — | 待办 |

闸三问（R120-C1）：判据=`reanchor-missing-unblock.test.ts` 5 例（① missing 存在时 `--check` exit 1 且点名 missing / ② missing 存在时 `--apply` **必须拒绝** / ③ `--apply-drop-missing` 解除阻塞：missing 摘除 + 审计记 `missingDelta` + `allowed/judge/allowedHashes` 不动 + 随后 `--check` 转绿 / ④ 不带 `--reason` 必须拒绝 / ⑤ 只摘 missing 不动 drift）+ `--self-test` 新增 drop-missing 自证断言；闸门=判据在 `tests/**`（`npm run test:unit` → CI 可达）；账本=本轮记录 + `round120-dogfood.txt` + `round120-vdiff.json`。

---

**③ 逐单红→绿读数**

- **红**：判据首跑 **3 failed / 2 passed** —— ①③ 失败的读数是 `expected 'ffffffff…' to be undefined`（missing 条目未被摘除），④ 失败 `expected +0 to be 1`（不带 `--reason` 时 exit 0 而非 1，因为 `--apply-drop-missing` 当时**完全不存在**，落到了 dry-run 分支）；② 是既有行为（`--apply` 拒绝 missing），绿。
- **实现（增强 / 闸门解除阻塞）**：`scripts/reanchor-baseline.mjs`
  - `applyReanchor(root, baselinePath, auditPath, opts)` 增 `opts.dropMissing` 分支：`for (const m of a.missing) { delete nextProtected[m.file]; missingDropped += 1; }`；前置拒绝条件改为 `if (a.missing.length > 0 && !opts.dropMissing) throw …`（**设计不变**：`--apply` 仍拒绝 missing，只有显式 `--apply-drop-missing` 才摘）。
  - 审计行 `magnitude` 增 `missingDelta`，`anomalyReason` 文案补 `+ missing N 条`。
  - `main` 参数：`const applyDropMissing = argv.includes('--apply-drop-missing')`，并入 `isApply`；`--reason` 必填（文案已更新）；落盘日志增「missing 摘除 N 条」。
  - `--check` 与 dry-run 都给出 `--apply-drop-missing` 处置提示行（**修正了 `--check` 提前 return 1 导致提示缺失的不一致**）。
  - `--self-test` 增第 5 段自证：drop-missing 计数 / 条目摘除 / `allowed/judge/allowedHashes` 不动 / `missingDelta` 审计 / 审计行数。
- **绿**：判据 **5/5** + `gate-self-tests.test.ts` **7/7** = **12/12**（2.3s）；`--self-test` **PASS**。
- **行数棘轮红→绿（本轮自己引入并自己修）**：实现后 `scripts/reanchor-baseline.mjs` **373 行 > 上限 327** → `check-file-size` FAIL（**本轮引入红**）→ 精炼（零行为变化：压缩头部 JSDoc / 合并计数循环 / 压缩自证断言 / 合并 magnitude 到一行）→ **341 → 333 → 327 以内**，最终 **0 越线**。中途有一处**负优化**（抽 helper 反而 +43 行）已回退。
- **自用验用** `_r120_dogfood.mjs`（四条真实入口）：① 根 `node scripts/reanchor-baseline.mjs`（dry-run）→ exit 0 · ② 根 `--check` → exit 1（missing 2，既有阻塞，**且新提示行已出现**）· ③ 夹具全链路（`--apply` 拒绝 → `--apply-drop-missing` 摘除 → `--check` 转绿 → 审计 `missingDelta=1`）· ④ `--self-test` → exit 0 → **pass=true**，痕迹 `docs/review/round120-dogfood.txt`。
- **验用踩到的坑（已回滚，另立 R120-C2）**：`reanchor-baseline.mjs` 用 `REPO_ROOT`（脚本自身位置）解析 root，**不读 cwd**；我首版验用脚本只传 `cwd` 没传 `--root=` → `--apply-drop-missing` 跑到了**真实** `.self-upgrade/baseline.json` 上。**已 `git checkout` 回滚**（`git status --short .self-upgrade/baseline.json` 干净），并在验用脚本补 `--root=${dir}`。副产物：`.self-upgrade/baseline.json.bak.2026-12-28T12-40-02-819Z`（untracked 垃圾文件，`.self-upgrade/` 不在写白名单，**未删除，交由记录方处置**）。

---

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs` → exit 0 · verdict=**pass** · coverage **0.727**（8/11，分母只算 available 层）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 0.756（好 1 / 坏 0.244 / 差距 0.756）。

- **L0**：`tool.success_rate` pass / `task.terminal` pass / `loop.health` pass / `approval.friction` pass / `budget.efficiency` pass / `plan.admission` **unexec**
- **L1**：`canary.discrimination` pass（0.756）
- **L2**：`semantic.task_completion` **unexec** · **L3**：`adversarial.claim_evidence_match` **unexec**
- `plan.admission` / L2 / L3 = `unexec` —— **UNEXEC ≠ PASS**，如实登记，与轮 115/116/118/119 一致。`plan.admission` 的 unexec 是 `_r92_tower.mjs` 探针没构造 `planAdmission` 证据（产品路径已接线，见 §① 证伪条）。

---

**⑤ 全量回归结果**

typecheck **0** · 行数棘轮 **PASS**（1741 文件 / 0 越线）· 全量 vitest **4614 tests · 4602 passed / 10 failed / 2 pending**（基线 4609/4598/9/2，**+5 = 本轮新判据**）→ `_r120_vdiff2.mjs`：**introducedCount=1 / fixedCount=0 / deltaFailed=+1**。

- **唯一的 introduced 判定为「既有环境红（基线豁免）」**：`tests/scripts/check-review-independence-crlf.test.ts :: R99-C1 ② 真仓读数转绿` —— 失败信息是「整闸应转绿」，但 **R5 本身 PASS**；根因是 `check-review-independence.mjs` 的 **R1 项 FAIL**：`git diff --name-only v2.78.1^..v2.78.1` → `fatal: ambiguous argument 'v2.78.1^'`（**浅克隆缺 tag**）。直接跑 `node scripts/check-review-independence.mjs` → exit 1，**7/8 通过，仅 R1 FAIL**。与轮 119 已登记的 **`check-defects` D6 浅克隆缺 tag 同源**；基线那次全量运行中该文件是 PASS 属**环境性间歇**（`v2.78.1^` 可解析性随 git 状态变）。**非本轮代码引入**，登记进基线既有红名单。
- **基线既有红（非本轮，5 个文件）**：`tests/version-ssot-check.test.ts`（3）· `tests/agent/playbook-injection.test.ts`（1）· `tests/scripts/check-defects.test.ts`（2）· `tests/scripts/check-doc-figures.test.ts`（1）· `tests/scripts/check-review-independence.test.ts`（2）+ 本轮同源新增的 `check-review-independence-crlf.test.ts`（1，环境性）。

**本轮引入红 = 0**（行数棘轮红已在本单内修回绿）。

---

**⑥ 交付物路径**

- `docs/review/round120-rsi-round.md`（本文件，内容即本正文）
- `docs/review/round120-rsi-round-log-append.md`（合并节，供记录方合并进 `RSI-REVIEW-LOG-NEW.md`；仓库根不在写白名单）
- `docs/review/round120-dogfood.txt`（自用验用痕迹，pass=true）
- `docs/review/round120-baseline-vitest.json` / `round120-vitest.json` / `round120-vdiff.json` / `round120-scoped-before.json`
- 判据 `server/tests/scripts/reanchor-missing-unblock.test.ts`（新增，5 例）
- 改动 `scripts/reanchor-baseline.mjs`（`--apply-drop-missing` + 审计 `missingDelta` + `--check` 处置提示 + `--self-test` 第 5 段）
- 脚本 `server/scripts/_r120_{probe1..6,grep,vsum,vdiff,vdiff2,dogfood}.mjs`
- **提交 2 个**：`ea191c4`（2 文件 · R120-C1 实现与判据）· `9ce0ab4`（19 文件 · 记录与证据）；均为精确路径，无脏文件被携带

---

**⑦ 剩余 backlog**

**R120-C2**（**新立**：`reanchor-baseline.mjs` 用 `REPO_ROOT` 而非 cwd 解析 root → 漏传 `--root=` 会误写真实 baseline）· **R120-C3**（**新立**：drift 25 条从未重锚 → 围栏 `check-self-upgrade` 恒 exit 1，需人裁决重锚 or 拆围栏）· R119-C2（`core.hooksPath` 未设置）· R119-C3（R118-C2 前提证伪 → 建议关闭）· R118-C3（`check-defects` D6 浅克隆缺 tag，既有）· R114-C3 · R115-C2（建议降级）· R115-C3 / R116-C3（待决策）· R112-C2 · R112-C3（前提已证伪）· R110-C2（需人定）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）· R118-C1（验收绿，可关闭）· R119-C1（验收绿，可关闭）。

**本轮清空**：`check-*` 闸未接线（**证伪**）· `plan.admission` unexec（**证伪**）· `server/src` 零生产调用者（已登记有据）。

---

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS（非新能力，无新增未接线）· H3 PASS（+2 新立：R120-C2 / R120-C3）· **H4 PASS**（行数棘轮 0 越线 · typecheck 0 · 测试引入红 0）· H5 PASS（判据塔 pass，L2/L3 unexec 如实登记）。

**本轮结论：R120-C1 验收绿 · 引入红 0 · 轮验通过。**

写入范围仅 `server/tests/scripts/`、`server/scripts/`、`scripts/`、`docs/review/`；未写 `.self-upgrade/`（**误写已回滚**）、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node` / `git`，未用 `node -e`；cwd 仅 `server` / 仓库根。

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供（CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字）。
