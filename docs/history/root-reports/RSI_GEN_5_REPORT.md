## 第 5 代（优化版）

- **任务族**：行为断言补全 (`--depth` / `BEHAVIOR_TASKS[2]` behavior-io) — 为 IO 类工具编写真正调用 handler 的行为测试
- **耗时**：约 200 秒（第 1 轮完成，第 2 轮 OOM 超时）
- **优化应用**：同 Gen 3
- **对抗验证结果**：
  - [x] `npm run check:tool-contract` — **通过** (28/28 工具)
  - [x] `npm run check:file-size` — 失败（seed-agent-loop.ts +3 行，预期内）
  - [x] `tsc --noEmit` — **通过**
  - [x] `git diff --check` — **通过**
  - [x] **行为测试自动验收** — **4 个文件全绿**（`behavior-pure`、`behavior-fs`、`behavior-io`、`tools-selftest`）

- **关键 diff**：
  - **新增文件**：`server/workspace/tests/behavior-io.test.ts` (32 行)
    - httpRequestTool: 非法 method `FOO` 返回 `TOOL_INVALID_ARGS`（不发真实请求）
    - evaluateExecCommand: `rm -rf /` 返回 `SECURITY_DENIED`
    - evaluateExecCommand: `git status` 在允许列表中返回 `ok=true`
    - execRequiresTwoStep: `node` → true, `git status` → false
  - 复用同一 session (`982f8fbd-...`)，第 1 轮成功

- **指标变化**：
  - 第 1 轮：干活轮 8.5s，采样 13.4s，验收通过
  - 第 2 轮：干活轮 193.9s，进程被 SIGKILL（OOM），未完成验收
  - 行为断言族 3 个任务（behavior-pure, behavior-fs, behavior-io）均已至少 1 轮完成并验收通过

- **是否进入下一代**：**是** — 行为断言族核心任务已全部完成（3/3），建议进入代码修复族 (Gen 6-10)

---

### 行为断言族总结 (Gen 3-5)
| 代 | 任务 | 状态 | 耗时 | 验收 |
|----|------|------|------|------|
| 3 | behavior-pure | ✅ 完成 | ~200s | ✅ 通过 |
| 4 | behavior-fs | ✅ 完成 | ~120s | ✅ 通过 |
| 5 | behavior-io | ✅ 完成(1/2轮) | ~200s | ✅ 通过 |

**结论**：行为断言族目标达成。所有 3 个行为测试文件已创建并通过自动验收。下一阶段进入代码修复族 (`--code`)。