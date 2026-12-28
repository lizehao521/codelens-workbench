## 轮 111 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 8/20 轮

> 合并节（供有权限侧追加到 `RSI-REVIEW-LOG-NEW.md`；CodeLens 不直读/不直写 840KB 主日志）。完整正文见 `docs/review/round111-rsi-round.md`。

**① 选择性声明**：任务书 backlog 为空 → 自主诊断立项。探针 `_r111_probe.mjs` 实测：轮 110 给 `buildDebtCoverage` 新增全量口径 `allRatio` 等 8 字段，但自检闸 `gate-debt.mjs --check` 只验 schema 名/导出 typeof/只读护栏，对覆盖度口径行为零探针（输出不含 `ratio`/`allRatio`/`全量口径`）→ 全量口径被改坏时 `--check` 仍报 `[OK]`（R58-C5 修过的「自检空转」在新增口径上的残留）。选 **R111-C1**（增强）。

**② 变更单**：R111-C1｜增强｜裸奔（自检闸覆盖面）｜`scripts/review/lib/gate-debt.mjs`（新纯函数 `checkDebtCoverageSelf(impl)`：合成夹具 0 blocking + 1 非阻断裸奔 → 断 `ratio=1 && allRatio=0 && allItems=1`，可注入坏 impl 验判别力）· `scripts/review/gate-debt.mjs`（`--check` 调用 + 导出表检查 + 输出点名「全量口径自检」）· 新判据 `server/tests/scripts/debt-check-coverage-probe.test.ts`（3 例）· 偏好第 27 条 `review-gate-debt-check-coverage-self`｜红 2 failed/1 passed → 绿 3/3｜提交 `0c25fa7`。新立 R111-C2（`--check` 对 `compareDebt`/`buildDebtHistory` 行为探针同缺）→ 待办，未顺手修。

**③ 验收**：typecheck 0 · 行数棘轮 1628 文件/0 越线 · `gate-debt --check` 0（含新自检）· `--coverage` allItems 76 / allRatio 0 / ratio 1 · `repro --check/--verify` 0 · 偏好 `--check` 27 条 · 判据塔 pass 0.727（L0 0.7/L1 1/L2 L3 null，UNEXEC≠PASS）· 全量 vitest 4571 / 4560 passed / 9 failed / 2 pending（基线 4568/4557/9/2，+3 全为新判据）→ **引入红 0** · 自用验用 FAIL=0/8。

**④ 自检**：H1 UNEXEC · H2–H5 PASS · 写入仅 `docs/review/` `server/tests/scripts/` `server/scripts/` `scripts/review/` `scripts/governance/` · 未写 `.self-upgrade/`、`.env*`、`codelens-run/` · exec 仅 node/git，无 `node -e`。**轮验绿。**

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供
