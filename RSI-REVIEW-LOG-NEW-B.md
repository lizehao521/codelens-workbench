# RSI 审查日志 NEW-B：片8 缺陷登记闸 + 片9 基准校准与防假绿

> 日期：2026-12-16
> 靶子：server/（run 收尾钩子 + backlog 登记 + baseline 机制 + 对抗验证对接）
> 代码版本：含片8 + 片9 全部改动

---

## 片8：缺陷登记闸（方案二·发动机）

### 改动清单
| 文件 | 动作 | 说明 |
|------|------|------|
| `server/src/services/rsi/defect-registrar.ts` | 新建 | 扫描 RunState → 缺陷记录 → backlog 候选池 → 去重 → 转正 |
| `server/src/services/rsi/defect-registrar.test.ts` | 新建 | 10 个单测覆盖扫描/去重/转正 |
| `server/src/services/agent/agent-finish.ts` | 修改 | finishRun 末尾接入 fire-and-forget 缺陷扫描钩子 |
| `server/src/services/agent/agent-loop.service.ts` | 修改 | finish() 传 traceId 给 finishRun（+1 行，棘轮留痕 attribution=human） |

### 设计决策
1. **纯函数为主**：scanRunForDefects 只吃 RunStateData，不碰 fs/db（便于单测）
2. **失败可降级**：写 backlog 失败 catch 住 warn，不阻断主流程
3. **行为有 trace**：每次登记发 SSE delta 帧（含扫描统计）
4. **缺省零回归**：仅在 run 收尾时调用，不影响既有 run 行为
5. **去重键**：source + location + evidence 摘要，同一场景并入既有条目
6. **转正**：promoteAgentActionable 把 candidate 中 agentActionable=true 的提升为 agent_actionable

### 扫描信号
- errors（RunState.errors）→ error 类型，agentActionable=true（error/timeout）
- degradedSlots（RunState.degradedSlots）→ degraded_slot 类型，agentActionable=false（需人配置 Key）
- rejectedTools（RunState.tools status='rejected'）→ rejected_tool 类型，agentActionable=false（安全网关正确行为，登记为「需关注」）
- uncaught（getFatalStats().total）→ uncaught 类型，critical，agentActionable=false（进程级问题必须人修）

### 验收
- ✅ 人为制造缺陷 → scanRunForDefects 能提取（单测覆盖 4 种信号 + 混合）
- ✅ 写入 backlog → 新建 candidate 条目（单测覆盖）
- ✅ 去重 → 同一场景并入既有条目（单测覆盖）
- ✅ 转正 → agentActionable=true 的 candidate → agent_actionable（单测覆盖）

---

## 片9：B3 基准校准与防假绿（方案三·方向盘）

### 改动清单
| 文件 | 动作 | 说明 |
|------|------|------|
| `server/src/services/rsi/baseline-audit.ts` | 新建 | 重锚审计 + 基线侧防假绿 + 漂移检测 |
| `server/src/services/rsi/baseline-audit.test.ts` | 新建 | 9 个单测覆盖审计/验证/漂移 |
| `server/src/tools/builtin/baseline-audit.tool.ts` | 新建 | 两个工具：baseline.drift_check + baseline.audit_log |
| `server/src/tools/builtin/baseline-audit.tool.test.ts` | 新建 | 工具冒烟测试（4 测） |
| `tests/baseline-audit-tools.test.ts` | 新建 | 工具引用注册（满足 tool-discipline 闸2） |
| `server/src/tools/builtin/index.ts` | 修改 | 注册两个新工具 |
| `server/src/controllers/rsi-apply.controller.ts` | 修改 | 补丁触碰 protected 文件时自动验证基线变更 |

### 三层防线
1. **重锚审计**：auditReanchor 纯函数（before/after 快照 → 幅度 → 异常判定），writeAuditLog 追加 JSONL，幅度超阈值（allowed/protected 变化 >5）自动告警
2. **防假绿基线侧**：verifyBaselineChange 纯函数——allowed 只能增不能减、protected 只能增不能减、judge 不能换、测试集合不能缩减；RSI Apply 控制器在补丁触碰 protected 文件时自动调用
3. **基线漂移检测**：detectBaselineDrift 纯函数（currentHashes vs baselineHashes → 偏差报告），runBaselineDriftCheck 读真实文件 hash 比对，偏差超阈值 → drifted=true 告警「需重锚」

### 设计决策
1. **纯函数为主**：auditReanchor / verifyBaselineChange / detectBaselineDrift 只吃数据结构
2. **失败可降级**：审计/检测/验证失败不阻断主流程（catch 住 warn）
3. **Agent 不得自证**：RSI Apply 控制器只做检测+告警，不自动通过——推给人
4. **工具缺省零回归**：baseline.drift_check / baseline.audit_log 只在显式调用时执行

### 验收
- ✅ 改基线留痕可审计（auditReanchor + writeAuditLog，单测覆盖正常+异常）
- ✅ 基线被锚歪能被检测（verifyBaselineChange，单测覆盖 4 种放水路径）
- ✅ 基线侧防假绿与判据侧同等级（复用 assessFalseGreen 语义，RSI Apply 自动调用）
- ✅ 基线漂移检测（detectBaselineDrift，单测覆盖无偏差/少量/超阈值）

---

## 验证结果
- typecheck：0 errors
- build：成功
- 测试：374/375 通过（1 flaky：tool-type-check 全量套件下超时，单跑通过）
- 新增测试：50 个全绿（defect-registrar 10 + baseline-audit 9 + tool 4 + tool-discipline 引用 2 + tool-discipline 8 + tool-discipline-mutation 17）
- 服务端重启：health 200

## 棘轮留痕
- `agent-loop.service.ts`：ceiling 1539→1540，attribution=human（finish() 传 traceId）
- 新增文件均在 300 行以内（defect-registrar 218 行、baseline-audit 247 行、baseline-audit.tool 116 行）
