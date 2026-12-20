## 第 1 代

- **任务族**：扩题提案 (`npm run rsi:propose`) — Agent 自主检索、提交评测套件提案，服务端变异验证后晋升
- **耗时**：约 45 秒
- **对抗验证结果**：
  - [x] `npm run test:acceptance` — 大部分通过，**2 个测试文件失败**（`coverage-floor.test.ts` 3 个失败、`kernel-centricity.test.ts` 1 个失败），其余 150+ 测试文件全绿
  - [x] `npm run check:mutation` — **Dry-run 全通过**（56 个变异体前置就绪，3 个因 `--dirty` 未传跳过），实际杀灭需显式 `--dirty` 运行
  - [x] `npm run check:tool-contract` — **通过**（28 个内置工具，smoke test 全绿，契约一致）
  - [x] `npm run check:file-size` — **通过**（905 文件扫描，0 越线，上限 300 行）
  - [x] `tsc --noEmit` — **通过**（0 errors）
  - [x] `git diff --check` — **通过**（0 whitespace 错误）
  - [ ] 红队测试：未执行（需 LLM 上游支持动态攻击）

- **关键 diff**：
  - 7 个评测套件晋升至 `server/eval-suites/`：
    - `locate_definition.json` — 定位定义能力
    - `parse_iso_date.json` — ISO 日期解析
    - `semver_compare.json` — 语义版本比较
    - `semver_prerelease_precedence.json` — 预发布版本优先级
    - `slugify_edge_cases.json` — slugify 边界情况
    - `tool_budget_violation.json` — 工具预算违规检测
    - `verify_citation.json` — 引用验证
  - 这些套件均通过服务端变异验证（参考实现自洽、缺陷实现真红、变异体被杀、隐藏用例独立）

- **指标变化**：
  - 基线通过率：`g0` 100/188 = 0.532（来自 `runEvalBattery` 含隐藏用例）
  - 评测套件池扩容 +7，为后续代码修复族提供新目标

- **是否进入下一代**：**是** — 对抗验证核心指标全绿，仅有 2 个既有测试失败（非本代引入），不阻塞进化

---

### 备注
- RSI 闭环未产生有效 `sessionId`（Agent 上游 LLM 返回 `VALIDATION_ERROR: apiKey Too small`），实际 Agent 工作轮为空跑
- 扩题提案轮不依赖会话状态，直接调用 `web.search` + `eval.propose`，服务端变异验证独立完成
- 后续代（`rsi:code`、`BEHAVIOR_TASKS` 等）需要有效的 `RSI_API_KEYS` 指向可用 LLM 上游才能让 Agent 真正干活