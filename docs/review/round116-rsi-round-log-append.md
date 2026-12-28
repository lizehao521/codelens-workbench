## 轮 116 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 13/20 轮 · 增强

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB 读上限：本节**由记录方合并**，CodeLens 不直读 / 不直写主日志。

### ① 诊断（方向一 空转 / 方向二 裸奔）

- **A1（空转 · 选中）**：`server/src/services/rsi/defect-registrar.ts` `writeToBacklog` 并入分支
  —— 转正判据写的是 `existing.defects.some(d => d.agentActionable)`，扫的是**条目里已有的全部缺陷**
  而不是**本次并入的那一条**。风险：账本谎报「可喂给 Agent」（事实来自新建条目，不是本次并入），
  且 `promoteAgentActionable` 只处理 candidate → 该条目再也回不到正确轨道。修复方向：只看本次并入的缺陷。
- **A2（核查）**：`writeToBacklog` 写盘失败回执 → 实测如实返回 `[]`，非缺口（R116-C2 关闭）。
- **A3（裸奔）**：新建条目含 actionable 缺陷仍 candidate —— 既有契约（`promoteAgentActionable` 负责）→ 另立单待决策（R116-C3）。
- **A4（死代码）**：`readBacklog()` src 内 0 调用（R113-C2，纯精炼，零行为影响）。
- **A5（核查）**：缺口池 38 项 / open 仅 1 项 `mcp-config-absolute-path-drift`（已不成立）→ R115-C2，建议降级。

闸三问（A1）→ 判据=`promote-source-invariant.test.ts` 4 例；闸门=typecheck + 行数棘轮 + 全量 vitest + `gate-debt --check` + `repro-test --check` + `check:doc-refs` + `check:review-independence`；账本=本轮记录 + `round116-dogfood.txt` + `round116-vitest-summary.json`。

### ② 变更单

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| R116-C1 | 增强 | 空转 A1 | `defect-registrar.ts` 并入分支 + `promote-source-invariant.test.ts` | 4 例红→绿 + 反向探针；既有判据不回归；引入红 0 | 单本体提交 | 验收绿 |
| R116-C2（新立） | 核查 | 空转 A2 | 写盘失败回执 | 实测已如实返回 `[]` | — | 关闭 |
| R116-C3（新立） | 增强 | 裸奔 A3 | 新建条目仍 candidate（既有契约） | 待定 · 需人决策 | — | 待办 |

### ③ 执行

- 改动：`server/src/services/rsi/defect-registrar.ts` 并入分支
  `if (existing.status === 'candidate' && defect.agentActionable)`（原来是 `existing.defects.some(...)`）。
  理由：转正判据必须只看**本次并入的缺陷**——条目里已有的 actionable 事实属于既有契约（新建条目由
  `promoteAgentActionable` 转正），拿它当转正依据会把「并入非 actionable 缺陷」误判为可转正。
- 判据：`server/src/services/rsi/promote-source-invariant.test.ts`（4 例：① 并入非 actionable 不得转正 ·
  ② 并入 actionable 必须转正 · ③ 契约锁死「转正 ⟺ 本次并入有 actionable」· ④ 对照组）。
- 红：2 failed / 2 passed。绿：4/4；R115-C1 `promote-invariant.test.ts` 4/4；`defect-registrar.test.ts` 12/12。
- 反向探针 `_r116_redprobe.mjs`：旧形态红（exit≠0），判据非恒真。
- 自用验用 `_r116_dogfood.mjs`（真实入口 `finishRun`）：pass=true，痕迹 `docs/review/round116-dogfood.txt`。

### ④ 验收

- typecheck **0** · 行数棘轮 **1682 / 0 越线** · `gate-debt --check` **0** · `repro-test --check` **0** ·
  `check:doc-refs` **9/9** · `check:review-independence` **7/7** · `check-self-upgrade-staged` **PASS** ·
  全量 vitest **4596 / 4585 passed / 9 failed / 2 pending**（基线 4592/4581/9/2，+4 本轮新判据）
  → introducedCount=0 / fixedCount=0 → **引入红 0**（基线豁免）。
- 判据塔：verdict=pass · coverage 0.727（8/11）· L0=0.7 / L1=1 / L2=null / L3=null · l0Trusted=true ·
  金丝雀 0.756；L2/L3/`plan.admission` = unexec（UNEXEC ≠ PASS，如实登记）。
- 基线既有红（非本轮）：`check-terminal-return-paths`（`runLoop:494`，`agent-loop.ts` 未改）·
  `check-defects` D6（26 处 `fixed_in` 指针漂移 · 浅克隆缺 tag）。
- 账本更新：本轮新增判据 4 例；能力账本未改（非新能力）。
- 自用确认：非新功能 → 自用验用按 §2 走真实入口 `finishRun`，痕迹可查。
