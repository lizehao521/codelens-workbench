# 从零构建 AI Agent 工作台：架构设计文档

> 基于 50+ 轮 RSI 自审查实战经验提炼。

## 一、七大核心系统

### 1. Agent 主循环
- 职责：任务规划 → 工具调用 → 结果观察 → 收敛/熔断/终止判定；流式输出、中断恢复、墙钟预算
- 关键接口：run(sessionId, prompt): RunState；abort(sessionId, reason)；resume(sessionId, checkpointId)；finish(runId, result) — 唯一终局出口
- 验收标准：① 每条 return 路径必须经过 finish() 或 closeFailedRun()（AST 判据可机械验证）；② 墙钟超时后 RunState 必须落 error 而非停在 running；③ 中断后 resume 不重跑已完成轮次
- 核心设计决策：终局收口必须是单一出口。50 轮审查中最高频的架构缺陷就是"收尾动作分散在多个出口"。

### 2. 多 Provider 接入层
- 职责：统一 OpenAI-compatible 适配；key 池轮换与故障转移；超时/重试/退避；两跳健康探测
- 关键接口：chat(messages, opts): Stream；probeProvider(providerId): { reachable, modelId, latencyMs }；rotateKey(sessionId): KeyEntry
- 验收标准：① 健康探测必须两跳：/models 返回 200 不算绿，必须跟一次真实推理（≤500 token）；② key 池轮换时同一会话不换 key（除非 key 失效）；③ 上游 503 时回执必须区分「上游不可达」与「代码失败」
- 核心设计决策：两跳探测是防"假绿"的唯一手段。

### 3. 工具系统
- 职责：注册中心、参数 schema 校验、审批/授权、并发控制与结果去重、失败输出消毒
- 关键接口：registerTool(def: ToolDef) — 含 name/wireName/risk/schema/handler；execute(call: ToolCallIR): ToolOutcome；approve(toolCallId, decision)
- 验收标准：① 不可信内容必须包在 [neutralized-boundary] 标记内再回灌模型；② 危险工具必须二次确认；③ 同一 call_id 的重复调用返回缓存结果不重执行
- 核心设计决策：失败路径的 observation 必须走与成功路径相同的渲染+消毒通道。

### 4. 安全治理
- 职责：鉴权（谁能写）与 schema 校验（写什么）正交；密钥不落盘；限流、熔断、常量时间比较、HMAC、TTL
- 关键接口：authenticate(req): Principal；authorize(principal, action, resource): boolean；validateInput(schema, input): ValidationResult
- 验收标准：① 鉴权与 schema 校验不可互相替代；② 密钥只存内存/localStorage，不落盘不落 DB；③ 常量时间比较防时序攻击；④ 限流按会话+按 IP 双维度
- 核心设计决策：纵深防御不是"加多层检查"，是每层管不同的事。

### 5. 记忆与上下文
- 职责：会话锚点、检索、token 预算与上下文压缩、长期记忆沉淀、代际交接
- 关键接口：buildContext(sessionId, runId): Message[]；compressContext(messages, budget): CompressedView；depositLesson(runId, lesson: Lesson)
- 验收标准：① 上下文压缩不得拆散工具调用组；② 长期记忆沉淀必须有 token 预算上限；③ 代际交接时上一代的经验必须注入下一代上下文
- 核心设计决策：上下文压缩的边界条件是"不拆散工具组"。

### 6. 质量门禁
- 职责：typecheck、单测覆盖率、行数棘轮闸、CI 门禁、CAS 版本号控制、数据库 migration 幂等
- 关键接口：typecheck(): { errors: number }；test(filter?): { passed, failed, skipped }；checkFileSize(): { files, overLimit, exempt }；migrate(db): MigrationResult
- 验收标准：① 行数棘轮：存量文件只许缩不许涨，新增文件 ≤300 行；② migration 必须幂等；③ CI 门禁全绿才算"做完了"
- 核心设计决策：行数棘轮是防"代码膨胀"的机械闸门。不抬 ceiling 是硬纪律。

### 7. 自改进闭环（RSI）
- 职责：基线 → 派单 → 围栏验证 → 失败归因 → 能力沉淀 → 代际交接 → 账本记账
- 关键接口：baseline(): Baseline；dispatch(task: TaskSpec): RunId；fence(runId): FenceResult；attribute(runId): Attribution；deposit(runId, lesson)
- 验收标准：① 尝试之间绝不重打基线；② 判据与允许清单每轮只读一次；③ 墙钟预算硬止损；④ 账本每步可追溯
- 核心设计决策：三条 RSI 安全约束是不可协商的。

## 二、三条 RSI 安全约束

1. 尝试之间绝不重打基线——否则上一轮改动会被吸收进新基线，让整套门禁静默失效。
2. 判据与允许清单每轮只读一次——避免「围栏守的是上一道题」。
3. 墙钟预算硬止损——单次派单可能耗时很长，必须有上限防止跑一整夜。

## 三、纵深防御

鉴权管「谁能写」、schema 管「写什么」——正交，不可互相替代。纵深防御不是"加多层同种检查"，是每层管不同维度的事。

## 四、失效可见

失败必须归因到「实现层 / 上游 / 基建」三选一，不允许整批静默吞掉。失败证据必须跟着错误走。

## 五、幂等与可交接

所有自动动作可重放、可追溯、可交棒。migration 必须幂等。代际交接时上一代经验必须注入下一代上下文。

## 六、三阶段路线图

### 阶段一：MVP（可用）
- 核心交付：最小 Agent 循环 + 1 个 Provider + 3~5 个核心工具 + 单测 + 基础鉴权
- 验收判据：能端到端完成一次带工具调用的任务，结果可观测
- 工期：2~3 周

### 阶段二：生产级
- 核心交付：多 Provider + key 池 + 限流/熔断/审批 + 全套质量门禁 + 可观测性
- 验收判据：typecheck 0 错误、单测全绿、故障注入下不越权不雪崩
- 工期：4~6 周

### 阶段三：自演进
- 核心交付：RSI 闭环 + 失败归因 + 能力沉淀 + 代际交接 + 账本
- 验收判据：系统能自动发现并修复一类问题，且每一步有账本可追溯
- 工期：6~10 周

## 七、一开始就该做对、后期极难补的决策

| 决策 | 补的成本 |
|---|---|
| 终局单一出口 | 重构整个 runLoop，50 轮后才补 |
| 失败 observation 走统一渲染+消毒 | 绕过消毒通道 = 提示注入 |
| 行数棘轮从第一天就上 | 后期上 = 存量文件全部超线 |
| 两跳健康探测 | 只看 /models = 假绿持续数周 |
| 不可信内容包边界标记 | 不包 = 模型被注入 |
| 幂等 migration | 旧库缺列 insert 报错 |
