## 第 4 代（优化版）

- **任务族**：行为断言补全 (`--depth` / `BEHAVIOR_TASKS[1]` behavior-fs) — 为文件类工具编写真正调用 handler 的行为测试
- **耗时**：约 120 秒（2 轮完成）
- **优化应用**：同 Gen 3
- **对抗验证结果**：
  - [x] `npm run check:tool-contract` — **通过** (28/28 工具)
  - [x] `npm run check:file-size` — 失败（seed-agent-loop.ts +3 行，预期内）
  - [x] `tsc --noEmit` — **通过**
  - [x] `git diff --check` — **通过**
  - [x] **行为测试自动验收** — **4 个文件全绿**（`behavior-pure`、`behavior-fs`、`behavior-io`、`tools-selftest`）

- **关键 diff**：
  - **新增文件**：`server/workspace/tests/behavior-fs.test.ts` (66 行)
    - create → read → list → overwrite 完整回环验证
    - 读取不存在文件返回 `not_found` 错误
    - 使用 `os.tmpdir()` 临时目录，测试隔离良好
  - 复用同一 session (`2ca29738-...`)，代际正确累加

- **指标变化**：
  - Judge 判决：4 次（fail=2, inconclusive=2）
  - RSI 代际：g0→g1 skipped, g1→g2 skipped（krsi 未安装）
  - 归因经验：4 条（policy#17, #18），涵盖收敛、预算、工具成功率、熔断策略
  - 基础设施噪声：4 次请求，0 超时，平均 32.5s，最长 101.9s

- **是否进入下一代**：**是** — behavior-fs 任务完成并验收通过

---

### RSI 读数分析
| 代际 | verdict | exit_code | 原因 |
|------|---------|-----------|------|
| g0→g1 | skipped | - | 首次运行，无上一代 manifest |
| g1→g2 | skipped | - | krsi 未安装 |

> **注意**：krsi 未安装导致无法产出真实的 improved/not_improved 判决。需编译 krsi 二进制并配置 `KRSI_BIN_PATH` 才能跑通完整 RSI 闭环。