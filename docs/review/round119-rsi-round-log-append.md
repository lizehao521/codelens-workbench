## 轮 119 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 16/20 轮

> 本轮节记录全文见 `docs/review/round119-rsi-round.md`（主日志超 500KB，按任务书不直读 / 不追加，由记录方合并）。

### ① 诊断

- 空转清单：A1｜`scripts/check-self-upgrade-staged.mjs`（B-3 守卫）｜闸存在但不生效：`core.hooksPath` 未设置 + `.git/hooks/pre-commit` 不存在 + CI 0 命中 + `server/tests/**` 0 命中｜风险 = R9-RC-C1 事故目录（`.self-upgrade/` 运行态产物入库）规则化排除失效｜方向 = 补自动化执行者（判据通道 + npm 入口）。
- 空转清单（证伪）：A2｜R118-C2「行数棘轮闸与基线未入库」｜实测三文件均已入库、0 变更｜**前提不成立** → 另立 R119-C3。
- 裸奔清单：B1｜守卫无任何判据覆盖（`server/tests/**` 0 命中）｜守卫被改坏也没人知道｜方向 = 补行为判据（能红能绿 + 反向探针）。
- 闸三问：A1 → 判据=新判据 6 例；闸门=接进 `server/package.json` `test:acceptance` 链尾（CI 可达）；账本=本轮记录 + dogfood 痕迹。

### ② 变更单

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| R119-C1 | 增强（接线） | 未接线# | `server/tests/scripts/check-self-upgrade-staged.test.ts`（新增 6 例）+ `server/package.json`（增 `check:self-upgrade-staged`，接进 `test:acceptance` 链尾） | 判据 6 例红→绿 + 反向探针；行数棘轮 0 越线；全量引入红 0 | 提交 SHA | 验收绿 |
| R119-C2 | 修复 | 闸未生效 | `core.hooksPath` 未设置 → `.githooks/pre-commit` 从未被 git 调用 | 待办 | — | 待办 |
| R119-C3 | 核查 | 前提证伪 | R118-C2 实测不成立（闸与基线均已入库） | 待办（建议关闭 R118-C2） | — | 待办 |

### ③ 执行

- 判据先行（红）：`check-self-upgrade-staged.test.ts` 首跑 **1 failed / 3 passed** —— 接线断言红：「守卫在 CI 里没有任何自动化执行者（core.hooksPath 也未设置）→ 这道闸是休眠的」。
- 口径修正：首版断言「ci.yml 文本里必须有守卫」是错口径（探针 8）；改为「CI 可达通道里存在真 spawn 守卫的执行者」（`ci.yml` 的 `npm run test:unit` → `tests/**` → 判据 spawn 守卫）。
- 实现（增强 / 接线）：`server/package.json` 增 `check:self-upgrade-staged`，接进 `test:acceptance` 链尾。**守卫脚本零改动**（零行为变化）。
- 绿：判据 **6/6**；typecheck **0**；守卫 server cwd 跑 → PASS。
- 反向探针 `_r119_redprobe.mjs`：基线 exit 1 → 守卫改成永远放行 exit 0 → 还原后 exit 0 → **判据非恒真 ✓**。
- 自用验用 `_r119_dogfood.mjs`：三条真实入口（根 npm / server npm / node 直跑）全 exit 0 → pass=true，痕迹 `docs/review/round119-dogfood.txt`。

### ④ 验收

- 命令与结果：typecheck ✓（0） / 行数棘轮 ✓（1723 文件 / 0 越线） / 测试 ✓（4609 tests · 4598 passed / 9 failed / 2 pending，基线 4603/4592/9/2，**+6 = 本轮新判据**） / `check-doc-refs` 9/9 / `check-review-independence` 7/7 / `check-value` 6/6 / `check-change-forms` 8/8 / `check-defects` 9/10（D6 既有红） / `check-self-upgrade-staged` PASS。
- 引入红：**0**（`_r119_vdiff.mjs`：introducedCount=0 / fixedCount=0 / deltaFailed=0）。
- 判据塔：verdict=**pass** · coverage **0.727**（8/11）· L0=0.7 / L1=1 / L2=null / L3=null · 金丝雀 0.756；`plan.admission` / L2 / L3 = **unexec**（UNEXEC ≠ PASS，如实登记）。
- 自用确认：**pass**（`docs/review/round119-dogfood.txt`）。
- 账本更新：本轮记录 + `round119-vitest-summary.json`。

### ⑤ backlog

R119-C2（`core.hooksPath` 未设置）· R119-C3（R118-C2 证伪，建议关闭）· R118-C3（D6 浅克隆缺 tag）· R114-C3 · R115-C2 · R115-C3 / R116-C3 · R112-C2 · R112-C3 · R110-C2 · R84-C1 · R83-C5 / R98-C2 · R99-C2 / R100-C2 · R99-C3 · R118-C2（证伪，建议关闭）· R118-C1（验收绿，可关闭）。

### ⑥ 自检

H1 UNEXEC（非本轮范围）· H2 PASS · H3 PASS（+2 新立）· **H4 PASS** · H5 PASS。

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供。
