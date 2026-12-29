# 轮 120 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 17/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

所有本轮产物都已提交，工作区干净。

---

**轮 120 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 17/20 轮 · 收口**

---

**① 自主 RSI 择优声明**

任务书给出的 backlog 为空。我用诊断探针 `_r120_probe1..6.mjs` + `_r120_grep.mjs` 实测后，择优选中 **R120-C1**：

**证伪三条（不立项）**：
- **`check-*` 闸未接线** → 16 个闸**全部**有 CI 执行者。`_r120_probe6.mjs` 按正确口径（闸是否被 CI 里真跑的 npm script 间接带进来）复测，`ci.yml`/`nightly.yml` 覆盖全部 16 个。**口径修正**：首版 probe4 用脚本名 stem 匹配，漏掉 `check:` 冒号写法，误报 10 个 —— 已订正。
- **`plan.admission` unexec** → `collectPlanAdmissionEvidence` 已接 `judge.evidence.ts:34`；`_r92_tower.mjs` 的 unexec 只是探针没构造证据。
- **`server/src` 零生产调用者 4 个** → `phase-criteria.ts` 是设计上的文本清单（已有真闸+反向探针）· `process-death-*` 是轮 21-22 已登记仅库内辅助 · `tool-forge-sandbox.mjs` 零引用。均登记有据。

**选中 R120-C1**：`scripts/reanchor-baseline.mjs --apply` 被 **missing 死锁** —— 实测 `--check` 报 **drift 25 / missing 2 / added 323**，`--apply` 因 2 条 missing **100% 抛错拒绝**。missing 根因是 **R58-M-C6 废弃脚本裁撤（`94510a2`）**删了 `scripts/check-a12-candidate.mjs` / `scripts/failure-stats.mjs`，baseline 里仍留着它们的条目 —— 工具**只报不清理**，重锚路径**永久封死**。`wiring-decisions.json` 对该脚本记 defer 且写「**先重锚再考虑接 `gate-self-tests`**」——「先重锚」从来做不到。

择优理由：**缺闸即补闸** —— 影响面 = 自我升级围栏的基线维护路径；风险 = drift 25 条使尺子与仓库真实状态持续偏离（围栏 `check-self-upgrade` 恒 exit 1，事实上失效）；类型 **增强**（补显式解除路径，**不改变**「missing 存在时 `--apply` 必须拒绝」的既有设计）。

---

**② 变更单表**

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|---|
| R120-C1 | 增强（闸门解除阻塞） | 闸三问# | 新判据 `server/tests/scripts/reanchor-missing-unblock.test.ts`（5 例）；`scripts/reanchor-baseline.mjs` 增 `--apply-drop-missing` | 5 例红→绿 + 自证仍绿 + 行数棘轮 0 越线 + 全量引入红 0 | **ea191c4** | **验收绿** |
| R120-C2（新立） | 修复 | 验用踩到 | 脚本用 `REPO_ROOT` 不读 cwd → 漏 `--root=` 误写真实 baseline | 待办 | — | 待办 |
| R120-C3（新立） | 核查 | 前提复核 | drift 25 条从未重锚（`R58-M-C14`）→ 围栏恒 exit 1 | 待办（需人裁决） | — | 待办 |

闸三问（R120-C1）：判据=5 例（① `--check` 报红点名 missing / ② `--apply` 必须拒绝 / ③ drop-missing 解除 + 审计 `missingDelta` + `allowed/judge/allowedHashes` 不动 + `--check` 转绿 / ④ 无 `--reason` 拒绝 / ⑤ 只摘 missing 不动 drift）+ `--self-test` 第 5 段；闸门=判据在 `tests/**` → `npm run test:unit` → CI 可达；账本=本轮记录 + `round120-dogfood.txt` + `round120-vdiff.json`。

---

**③ 逐单红→绿读数**

- **红**：判据首跑 **3 failed / 2 passed** —— `--apply-drop-missing` 完全不存在（③ 报 `expected 'ffffffff…' to be undefined`；④ 报 `expected +0 to be 1`，因落到了 dry-run 分支）。
- **实现**：`applyReanchor` 增 `opts.dropMissing`（摘 missing + `missingDropped` 计数）；拒绝条件改为 `a.missing.length > 0 && !opts.dropMissing`（设计不变）；审计 `magnitude` 增 `missingDelta`；`main` 增 `--apply-drop-missing`（并入 `isApply`，`--reason` 必填）；`--check` 与 dry-run 都给处置提示；`--self-test` 增第 5 段自证。
- **绿**：判据 **5/5** + `gate-self-tests.test.ts` **7/7** = **12/12**（2.3s）；`--self-test` **PASS**。
- **行数棘轮红→绿（本轮自己引入并自己修）**：实现后 373 行 > 上限 327 → `check-file-size` FAIL → 精炼（零行为变化）→ 最终 **0 越线**。中途一处负优化（抽 helper 反而 +43 行）已回退。
- **自用验用** `_r120_dogfood.mjs` 四条真实入口（dry-run / `--check` / 夹具全链路 / `--self-test`）→ **pass=true**，痕迹 `docs/review/round120-dogfood.txt`。
- **验用踩坑（已回滚，另立 R120-C2）**：脚本用 `REPO_ROOT` 而非 cwd 解析 root；首版验用只传 `cwd` 没传 `--root=` → `--apply-drop-missing` 误跑在**真实** `.self-upgrade/baseline.json` 上 → 已 `git checkout` 回滚干净。副产物 `.self-upgrade/baseline.json.bak.2026-12-28T12-40-02-819Z`（untracked，`.self-upgrade/` 不在写白名单，**未删，交记录方处置**）。

---

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs` → exit 0 · verdict=**pass** · coverage **0.727**（8/11，分母只算 available 层）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 0.756。

- **L0**：`tool.success_rate` / `task.terminal` / `loop.health` / `approval.friction` / `budget.efficiency` 全 pass / `plan.admission` **unexec**
- **L1**：`canary.discrimination` pass（0.756）· **L2**：`semantic.task_completion` **unexec** · **L3**：`adversarial.claim_evidence_match` **unexec**
- **UNEXEC ≠ PASS**，如实登记，与轮 115/116/118/119 一致。

---

**⑤ 全量回归结果**

typecheck **0** · 行数棘轮 **PASS**（1743 文件 / 0 越线）· 全量 vitest **4614 tests · 4602 passed / 10 failed / 2 pending**（基线 4609/4598/9/2，**+5 = 本轮新判据**）→ `_r120_vdiff2.mjs`：**introducedCount=1 / fixedCount=0 / deltaFailed=+1**。

- **唯一的 introduced 判定为「既有环境红（基线豁免）」**：`check-review-independence-crlf.test.ts :: R99-C1 ②` —— 失败是「整闸应转绿」但 **R5 本身 PASS**；根因是 `check-review-independence.mjs` 的 **R1 项 FAIL**：`git diff v2.78.1^..v2.78.1` → `fatal: ambiguous argument`（**浅克隆缺 tag**）。直接跑该闸 → exit 1，**7/8 通过，仅 R1 FAIL**。与轮 119 已登记的 **`check-defects` D6 浅克隆缺 tag 同源**，**非本轮代码引入**。
- **基线既有红（非本轮，5 文件）**：`version-ssot-check.test.ts`(3) · `agent/playbook-injection.test.ts`(1) · `scripts/check-defects.test.ts`(2) · `scripts/check-doc-figures.test.ts`(1) · `scripts/check-review-independence.test.ts`(2)。

**本轮引入红 = 0**。

---

**⑥ 交付物路径**

- `docs/review/round120-rsi-round.md`（已写入，内容即本正文）
- `docs/review/round120-rsi-round-log-append.md`（已写入 · 合并节，供记录方合并进 `RSI-REVIEW-LOG-NEW.md`；仓库根不在写白名单）
- `docs/review/round120-dogfood.txt`（已写入，pass=true）
- `docs/review/round120-baseline-vitest.json` / `round120-vitest.json` / `round120-vdiff.json` / `round120-scoped-before.json`（已写入）
- 判据 `server/tests/scripts/reanchor-missing-unblock.test.ts`（新增，5 例）
- 改动 `scripts/reanchor-baseline.mjs`
- 脚本 `server/scripts/_r120_{probe1..6,grep,vsum,vdiff,vdiff2,dogfood,move}.mjs`
- **提交 3 个**：`ea191c4`（2 文件 · R120-C1）· `9ce0ab4`（19 文件 · 记录与证据）· `f7c556a`（1 文件 · 回填提交号）；均为精确路径，无脏文件被携带

---

**⑦ 剩余 backlog**

R120-C2（**新立**：脚本用 `REPO_ROOT` 不读 cwd）· R120-C3（**新立**：drift 25 条从未重锚，需人裁决）· R119-C2 · R119-C3（建议关闭）· R118-C3 · R114-C3 · R115-C2（建议降级）· R115-C3 / R116-C3（待决策）· R112-C2 · R112-C3（前提已证伪）· R110-C2（需人定）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）· R118-C1（可关闭）· R119-C1（可关闭）。

**本轮清空**：`check-*` 闸未接线（证伪）· `plan.admission` unexec（证伪）· `server/src` 零生产调用者（已登记有据）。

---

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS（非新能力，无新增未接线）· H3 PASS（+2 新立）· **H4 PASS**（行数棘轮 0 越线 · typecheck 0 · 测试引入红 0）· H5 PASS（判据塔 pass，L2/L3 unexec 如实登记）。

**本轮结论：R120-C1 验收绿 · 引入红 0 · 轮验通过。**

写入范围仅 `server/tests/scripts/`、`server/scripts/`、`scripts/`、`docs/review/`；未写 `.self-upgrade/`（**误写已回滚**）、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node` / `git`，未用 `node -e`；cwd 仅 `server` / 仓库根。

token 账：本轮 prompt=21841511 / completion=44598（来源：session_r120.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。