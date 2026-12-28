## 轮 113 · RSI 自用写路径的锁裸奔（promoteAgentActionable 锁外 RMW）· 自主 RSI 择优 · 20 轮任务第 10/20 轮

> 本节为 `RSI-REVIEW-LOG-NEW.md`（840KB > 500KB 读上限，CodeLens 不直读/不直写）的**合并节**，供有权限侧合并。全文另见 `docs/review/round113-rsi-round.md`。

- **模式**：自主 RSI 择优（backlog 为空 → 诊断后自主立项）
- **变更单**：R113-C1（修复，锁外 RMW）→ 验收绿；新立 R113-C2 / R113-C3 进 backlog
- **提交**：`7f48930` R113-C1 修复: promoteAgentActionable 的读-改-写纳入 withBacklogLock 同一把锁

### 诊断（双循环互审）

- **裸奔清单 B1**｜`server/src/services/rsi/defect-registrar.ts` `promoteAgentActionable`｜同文件 `writeToBacklog` 早在 FIX(H) 就上了 `withBacklogLock`，`promoteAgentActionable` 仍是 `readBacklogFrom` → 改内存 → `writeBacklogAtomic` **整段锁外**｜风险：两个 run 并发收尾时后写者用旧快照整体覆写，先写者刚登记的缺陷静默丢弃（账本丢条、内循环燃料丢失、无报错）｜修复方向：把整段 RMW 纳入同一把锁
- **空转清单 A1**｜同文件 `readBacklog()`（line 183）｜零调用方（全仓仅定义处出现）→ 死代码（**另立 R113-C2，不顺手修**）
- **裸奔清单 B2**｜`.self-upgrade/backlog.json` 340 entries / 4094 defects，全为 `status=candidate`→ 无收口态；promote 未见真实调用（**另立 R113-C3**）
- **证伪**｜R112-C3 前提「1.9MB 读不动」实测不成立（`readFileSync` 全文可解析）→ 建议降级/关闭
- **闸三问**：B1 → 判据=`backlog-promote-lock.test.ts` 5 例（含反向探针 + 对照组）；闸门=typecheck + 行数棘轮 + 全量 vitest + `gate-debt --check` + `repro --check`；账本=本轮记录 + `round113-dogfood.txt` + 新立 R113-C2/C3

### 变更单

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|---|
| R113-C1 | 修复 | 裸奔 B1（诊断新立） | `server/src/services/rsi/defect-registrar.ts` · 新增 `server/src/services/rsi/backlog-promote-lock.test.ts` | 5 例红→绿（含反向探针 + 对照组）；行为不变（既有 12 例全绿）；引入红 0 | `7f48930` | 验收绿 |
| R113-C2 | 修复 | 空转 A1（诊断新立） | 同文件 `readBacklog()` 零调用方（死代码） | 待定 | — | 待办 |
| R113-C3 | 核查 | 裸奔 B2（诊断新立） | `.self-upgrade/backlog.json` 只进不出 / promote 接线待查 | 待定 | — | 待办 |

### 四步执行

1. **判据/红**：先写 5 例 → 首跑 **1 failed / 4 passed**（失败 = ①「promote 未持有/未回收锁」）；④ 对照组与 ⑤ 反向探针证明观测非恒真
2. **实现到绿**：`promoteAgentActionable` 整段包进 `withBacklogLock`（+20/−14，语义零变化）→ **5/5 passed**；受影响 2 文件 **17/17 全绿**
3. **自用验用**：`_r113_dogfood.mjs` 经真实模块入口子进程交替 4 次 write/promote → `entries=3`（无丢条）· 状态 `{"agent_actionable":3}` · 残留 `.lock`=false → **PASS**，痕迹 `docs/review/round113-dogfood.txt`
4. **对账/账本/提交**：`7f48930`（精确路径 2 文件，+146/−14）

### 验收（判据塔 + 全量回归）

- 判据塔：`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ exit 0 · verdict=**pass** · coverage **0.727**（8/11，分母只算 available）· L0=0.7 / L1=1 / L2=null / L3=null · l0Trusted=true · 金丝雀 0.756；`plan.admission` / L2 / L3 为 unexec（UNEXEC ≠ PASS）
- typecheck 0 · 行数棘轮 **1643 文件 / 0 越线** · `gate-debt --check` 0 · `--coverage` blocking 0 / ratio 1 / allItems 76 / allRatio 0 · `repro --check` 0 · `--verify` 0/0/0 · 偏好 `--check` 28 条 0 · `check:doc-refs` 9/9 · `check:review-independence` 7/7
- 全量 vitest **4584 tests · 4573 passed / 9 failed / 2 pending**（基线 4579/4568/9/2，+5 = 本轮新判据）→ **引入红 0**，9 条 failed 与基线同名同类 → 基线豁免
- 自检 H1 UNEXEC / H2 PASS / H3 PASS / H4 PASS（引入红 0）/ H5 PASS

### 剩余 backlog

R113-C2 · R113-C3 · R112-C2 · R112-C3（前提已证伪，建议降级/关闭）· R110-C2（需人定）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。

token 账：由宿主提供（Agent 不可见，按 §15.2 不估算、不编造）。
