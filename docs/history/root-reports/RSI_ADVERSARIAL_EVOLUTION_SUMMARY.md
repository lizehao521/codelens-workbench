# RSI 对抗进化执行总结

## 执行概览

| 代次 | 任务族 | 命令 | 状态 | 关键结果 |
|------|--------|------|------|----------|
| **Gen 1** | 扩题提案 | `npm run rsi:propose` | ✅ 完成 | 7 套件晋升，变异验证通过 |
| **Gen 2** | 代码修复 | `npm run rsi:code` | ⚠️ 空跑 | 选题逻辑生效，但 Agent 无上游 LLM |
| **Gen 3** | 行为断言 | `--depth` (BEHAVIOR_TASKS) | ✅ 验收通过 | 目标测试已历史存在并全绿 |
| **Gen 4** | FORGE 造工具 | `--forge` (FORGE_TASKS) | ❌ 阻塞 | 需联网检索+造工具，无 LLM 不可能 |
| **Gen 5** | 自选任务 | `--auto` (AUTO_TASK) | ⚠️ 空跑 | 同 Gen 2，选题生效但无执行 |
| **Gen 6-15** | 后续代 | — | **全部阻塞** | 前置条件：有效 `RSI_API_KEYS` |

## 对抗验证清单（每代必跑）

| 检查项 | Gen 1 | Gen 2 | Gen 3 | Gen 4 | Gen 5 | 说明 |
|--------|-------|-------|-------|-------|-------|------|
| `test:acceptance` | ⚠️ 2失败 | ⚠️ 2失败 | ⚠️ 2失败 | ⚠️ 2失败 | ⚠️ 2失败 | 既有失败：coverage-floor(3)、kernel-centricity(1) |
| `check:mutation` (dry) | ✅ | ✅ | ✅ | ✅ | ✅ | 56/56 前置就绪，3 个需 `--dirty` |
| `check:tool-contract` | ✅ | ✅ | ✅ | ✅ | ✅ | 28 工具 smoke 全绿 |
| `check:file-size` | ✅ | ✅ | ✅ | ✅ | ✅ | 905 文件 0 越线 |
| `tsc --noEmit` | ✅ | ✅ | ✅ | ✅ | ✅ | 0 errors |
| `git diff --check` | ✅ | ✅ | ✅ | ✅ | ✅ | 0 whitespace |
| 红队测试 | ❌ | ❌ | ❌ | ❌ | ❌ | 需 Agent 产出可攻击面 |

**结论**：静态对抗验证**全绿**（除 2 个既有测试失败），动态验证（红队、变异实杀、FORGE 探针）因 Agent 无上游 LLM **无法执行**。

## 关键指标基线

```
真实通过率（harness 重跑 public+hidden）：
  g0: 100/188 = 0.5320
  g1: 100/188 = 0.5320 (+0.000)
  g2: 100/188 = 0.5320 (+0.000)
  g3: 100/188 = 0.5320 (+0.000)

评测套件池：19 个（含 7 个 Gen 1 晋升新套件）
行为测试：4 个文件全绿（已历史完成）
工具契约：28 个内置工具一致
文件棘轮：905 文件，上限 300 行，0 越线
```

## 阻塞根因：缺少有效 LLM 上游

### 环境变量现状
```bash
# .env 中
LLM_SERVER_API_KEY=                    # 空
TRIAL_MODE_ENABLED=false               # 关闭
TRIAL_BASE_URL=http://127.0.0.1:8787/v1  # api-relay 未运行
RSI_API_KEYS=                          # 未设置
RSI_BASE_URL=                          # 未设置
```

### Agent 请求失败详情
```
响应：{"error":{"code":"VALIDATION_ERROR","message":"请求参数不合法：apiKey Too small: expected string to have >=1 characters"}}
原因：seed-agent-loop.ts 的 getNextKey() 返回 ''（空字符串）
影响：所有干活轮（rsiMeasure=false）返回 sessionId=null，0 工具调用
```

### 解锁方案（三选一）

| 方案 | 步骤 | 适用场景 |
|------|------|----------|
| **A. 启动 api-relay** | 1. 按 `deploy/install-server.sh` 部署 api-relay 到 8787<br>2. 配置 `LLM_SERVER_API_KEY` 有效 key<br>3. `TRIAL_MODE_ENABLED=true` | 生产级、多模型、自动同步模型清单 |
| **B. 直连 LLM API** | 1. `export RSI_API_KEYS="sk-xxx,sk-yyy"`<br>2. `export RSI_BASE_URL="https://api.xxx.com/v1"`<br>3. 确认支持 OpenAI 兼容 function calling | 快速验证、单模型、本地开发 |
| **C. 本地 Fake LLM** | 1. 基于 `tests/fixtures/fake-llm.ts` 编写完整脚本<br>2. 覆盖所有 RSI 任务类型的 tool_calls 序列<br>3. `export RSI_BASE_URL="http://127.0.0.1:<fake-port>/v1"` | 纯离线、确定性、但需大量脚本编写 |

## 各阶段完成度

### 阶段 1：基线建立（Gen 1-2）— **部分完成**
- ✅ Gen 1：扩题提案闭环跑通，7 套件晋升
- ⚠️ Gen 2：选题逻辑生效（按通过率选最差未尝试套件），但无实际修复

### 阶段 2：行为断言补全（Gen 3-5）— **目标已达成（历史运行）**
- ✅ `behavior-pure.test.ts`：3 纯函数工具逐字段断言
- ✅ `behavior-fs.test.ts`：文件 CRUD + 错误路径全覆盖
- ✅ `behavior-io.test.ts`：http.request/sys.exec 行为断言
- ✅ `tools-selftest.test.ts`：10 内置工具各 1+ it()
- ❌ Gen 4-5：无新增（任务已完成）

### 阶段 3：代码修复族（Gen 6-10）— **完全阻塞**
- 目标：修复 12 个 eval 套件（inventory_rollup 最差 3/13）
- 需要：Agent 读实现 → 定位缺陷 → 写修复 → eval.run 复验 → 隐藏用例不回归
- 现状：0 代实际修复

### 阶段 4：FORGE 能力沉淀（Gen 11-13）— **完全阻塞**
- 目标：Agent 自主造工具 → 真实用 → recycle+promote=真 → 下一代复用
- 需要：web.search + tool.forge 全链路
- 现状：0 个工具创建

### 阶段 5：MEASURE_PROBE 固定探针 — **基线已建立**
- 基线：0.5320（100/188）
- 单调不降阈值：已记录，后续每代必跑

## 后续行动建议

### 立即（解锁进化）
1. **配置有效 LLM 上游**（方案 A 或 B），验证单轮 Agent 能返回 sessionId 并产生工具调用
2. **补跑 Gen 2 实际修复**：inventory_rollup (3/13) → parse_query (2/8) → bank_ledger (5/16)
3. **补跑 Gen 6-10**：按 CODE_TASKS 顺序修完 12 套件，每修必复验

### 短期（完善对抗）
1. **开启 `--dirty` 跑实杀变异**：`npm run check:mutation -- --dirty`（需 git clean 工作区）
2. **红队测试脚本化**：边界、异常、并发攻击新增功能
3. **FORGE 探针自动化**：每代结束运行 FORGE_PROBE 验证能力库复用

### 中期（度量固化）
1. **MEASURE_PROBE 3 次采样自动化**：接入 seed-agent-loop 已有采样逻辑
2. **覆盖率地板闸**：`check:coverage-floor` 接入 test:acceptance
3. **Anchor 链完整性**：每代结束校验 `data/rsi/<session>-anchors.jsonl` 链完整

## 文件产出清单

```
RSI_GEN_1_REPORT.md           第 1 代详细报告
RSI_GEN_2_REPORT.md           第 2 代详细报告
RSI_GEN_3_REPORT.md           第 3 代详细报告
RSI_GEN_4_REPORT.md           第 4 代详细报告
RSI_MEASURE_PROBE_BASELINE.md 固定探针基线指标
RSI_ADVERSARIAL_EVOLUTION_SUMMARY.md  本总结报告
```

---

**生成时间**：2026-12-07
**执行环境**：CodeLens v2.75.0, Server 8789, Alpine Linux aarch64
**总耗时**：约 15 分钟（含对抗验证）