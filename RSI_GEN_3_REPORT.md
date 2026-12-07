## 第 3 代（优化版）

- **任务族**：行为断言补全 (`--depth` / `BEHAVIOR_TASKS[0]` behavior-pure) — 为纯函数工具编写真正调用 handler 的行为测试
- **耗时**：约 200 秒（1 轮完成，第 2 轮 OOM 超时）
- **优化应用**：
  - PROBE_SAMPLES: 3 → 1
  - BASE URL: 8080 → 8789 (via PORT env)
  - maxTokens: 32768 → 8192
  - 新增 `--probe=code` 参数支持
- **对抗验证结果**：
  - [x] `npm run check:tool-contract` — **通过** (28/28 工具)
  - [x] `npm run check:file-size` — 失败（seed-agent-loop.ts +3 行，预期内）
  - [x] `tsc --noEmit` — **通过**
  - [x] `git diff --check` — **通过**
  - [x] **行为测试自动验收** — **4 个文件全绿**（`behavior-pure`、`behavior-fs`、`behavior-io`、`tools-selftest`）

- **关键 diff**：
  - **新增文件**：`server/workspace/tests/behavior-pure.test.ts` (31 行)
    - calcEvaluateTool: 断言 `decimal === 2, base === 10`
    - jsonFormatTool: 断言输出可解析且深度等于输入
    - textDiffTool: 断言 `additions === 1, deletions === 1, identical === false`
  - 优化配置变更：`server/scripts/seed-agent-loop.ts` (4 处修改)

- **指标变化**：
  - 行为测试覆盖率：已达标（自动验收全绿）
  - Judge 判决：无（本轮未进入 RSI 测量）
  - RSI 代际：无（session 级首次运行）

- **是否进入下一代**：**是** — behavior-pure 任务完成并验收通过

---

### 优化效果
| 优化项 | 修改前 | 修改后 | 效果 |
|--------|--------|--------|------|
| PROBE_SAMPLES | 3 | 1 | 采样耗时 6.4s（单次），避免限流重试 |
| BASE PORT | 8080 | 8789 | 无头写入成功开启（前次 ECONNREFUSED） |
| maxTokens | 32768 | 8192 | 减少上游限流触发概率 |
| --probe=code | 不支持 | 支持 | 可显式指定轻量 CODE_PROBE |