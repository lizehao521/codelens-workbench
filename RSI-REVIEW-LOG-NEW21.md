# RSI 代码审查日志 - NEW21

> 对照「从零构建 AI Agent 工作台」架构设计文档（强化Agent.txt + CODELENS-MANUAL.md），对七大核心系统进行差距分析

---

## 审查框架

**七大核心系统**：
1. Agent主循环
2. 多Provider接入
3. 工具系统
4. 安全治理
5. 记忆与上下文
6. 质量门禁
7. RSI闭环

**差距等级**：
- P0 缺失：设计要求但代码完全没有实现
- P1 部分：代码实现了但不完整/不符合设计
- P2 优化：代码实现了但有改进空间

---

## 阶段 1：Agent 主循环
---

## 阶段 1：Agent 主循环 - 审查发现

### 设计文档要求（强化Agent.txt + CODELENS-MANUAL.md）
1. **闭环架构**：`Improve(π) = π --Act--> τ --Judge--> r --Update--> π'` - 完整的强化闭环
2. **四条铁律**：C1中心性、C2闭环、C3自证、C4不外推
3. **判据塔 L0-L3**：机械/金丝雀/语义/红队四层，低层不能替高层签字
4. **工具即义肢**：任务作用域内临时创建，用完必删，经验写回π
4. **预算管理**：token预算、时间预算、工具调用次数预算
5. **中止/恢复**：支持中止信号传播、支持从任意工具调用恢复
6. **RSI桥接**：双轨并存，不阻断主闭环，旁路对账

### 代码现状（agent-loop.service.ts 1534行）
✅ **已实现**：
- 完整的 run() 生命周期：prepareSession → runLoop → finalizeRun
- 双通道支持：native（function calling）+ react（ReAct解析）
- 预算系统：token/时间/工具调用三重预算，支持动态调整
- 中止处理：RunCancellation统一管理，支持SIGTERM/SIGINT/用户中止
- 恢复机制：resumeFromCallId支持倒带重跑
- 上下文管理：ContextManager构建view，支持occupancy检查
- 判据塔集成：可选注入JudgeService，任务结束产出结构化判决
- Update闭环：policy.applyFromJudge生成π增量，支持单调门
- RSI桥接：runRsiBridge异步旁路对账，支持LLM归因回写π
- 熔断器：CircuitBreaker按工具维度记录成功/失败
- 收敛检测：ConvergenceDetector防止无效循环
- 复核服务：可选ReviewService做独立复核
- 观测面：TraceService记录act/judge/update span
- 检查点：可选CheckpointService自动快照回滚

### 差距分析

| 编号 | 设计要求 | 代码现状 | 等级 | 修法建议 |
|-----|---------|---------|------|---------|
| AL-01 | C3自证：判据本身要有正常例/金丝雀/破坏夹具/判别力自证 | JudgeService存在但未在agent-loop中强制校验判据自证 | P1 | 在maybeDepositLesson前增加判据自证检查，未通过则降级或拒绝 |
| AL-02 | C4不外推：UNEXEC不等于PASS，诚实标记 | 代码中有UNEXEC处理但分散，缺统一标记机制 | P1 | 引入统一的EvidenceKind枚举（static/unit/live/unexec），所有判决带kind |
| AL-03 | 工具即义肢：任务结束必删，沉淀三问 | cleanupForgedTools在finish中调用，但未验证沉淀三问是否回答 | P0 | 强制在cleanupForgedTools前检查lesson沉淀配对，未配对则报警不删 |
| AL-04 | 判据塔L0-L3分层：低层不能替高层签字 | JudgeService判决逻辑在别处，agent-loop只消费verdict，未验证分层 | P1 | 在judge.judge()返回前验证L0通过才进L1，L1通过才进L2... |
| AL-05 | 饱和非终点：该扩任务空间而非改判据 | 无饱和检测与任务空间扩展机制 | P2 | 增加饱和度指标监控，触发时建议扩展taskKind或provider |
| AL-06 | 记忆口径分开：失败/对话/任务/回滚点不能互相冒充 | 记忆写入分散在messages/tool_calls/policy_injections，无统一口径 | P1 | 引入MemoryKind枚举，所有记忆写入带kind标记 |
| AL-07 | 证据链与闸门进架构 | 有trace span但缺乏证据链完整性校验（如meta事件丢失检测） | P1 | 在runLoop结束前校验关键事件完整性，缺失则标记evidence_gap |
