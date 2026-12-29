# 轮 80b · §17.2 模型绑定 + 裁判≠运动员 重验（修正轮 80 的 stale 输入结论）

**背景**：轮 80 的 §17.2 验证读了 stale `_v55-part3.md`（Judge L2 仍为 OpenPangu-2.1-Pro 403），得出「协议指定 SenseNova/OpenPangu/Deepseek 组合、Judge L2 403」的错误结论。实际主 v5.5 已换 GLM-5.3-Flash。本轮用**修正后**输入重验 §17.2 + 裁判≠运动员。

## 输入（修正后读入）
- `docs/prompt-book/_v55-part3.md` §17.2 —— 2026-12-27 实际绑定（5 行表）
- `docs/prompt-book/v5.5-变更说明.md` §五 —— 模型配置入库表（probe_status：supported）

## 两个重验点（逐项核）

### 1. §17.2 当前模型绑定（Judge L2=GLM-5.3-Flash）

**协议正文证据**（`_v55-part3.md` §17.2）：

```markdown
| 角色 | 绑定模型 | 模型 id（magpie 中继） | 实测能力 | 状态 |
|---|---|---|---|---|
| 运行 / 执行主链 | group-2 路由组 | `group/group-2` | 原生 function calling、ctx ≥128K | ✅ 已配置（驱动默认） |
| Act 执行 | SenseNova-6.9-Flash | `raccoon/sn-sensenova-6-9-flash` | 原生 function calling、ctx ≥128K | ✅ 探测通过 |
| Judge L2 语义判 | GLM-5.3-Flash | `raccoon/sn-glm-5-3-flash` | 原生 function calling、ctx ≥128K | ✅ 探测通过（换自 OpenPangu 403） |
| L3 红队 | Deepseek 3.2 | `kiro/deepseek-3.2` | 原生 function calling、ctx ≥128K | ✅ 探测通过 |
| Update 提案 | DeepSeek-V4.1-Flash-1017 | `raccoon/sn-deepseek-v4-1-flash-1017` | 原生 function calling、ctx ≥128K | ✅ 探测通过 |
```

**关键修正**：
- **轮 80 错误**：误读为 OpenPangu-2.1-Pro（403）
- **轮 80b 重验正确**：Judge L2 = GLM-5.3-Flash，`raccoon/sn-glm-5-3-flash`
- **换自 OpenPangu 403 说明**：文中明确注明「（换自 OpenPangu 403）」

**入库证据**（`v5.5-变更说明.md` §五）：

```markdown
| 角色 | 模型 id（magpie 中继） | 探测 | 入库 probe_status |
|---|---|---|---|
| 运行 / 执行主链 | `group/group-2` | 原生 function calling ✅ | supported |
| Act 执行 | `raccoon/sn-sensenova-6-9-flash` | 原生 function calling ✅ | supported |
| Judge L2 语义判 | `raccoon/sn-glm-5-3-flash` | 原生 function calling ✅ | supported |
| L3 红队 | `kiro/deepseek-3.2` | 原生 function calling ✅ | supported |
| Update 提案 | `raccoon/sn-deepseek-v4-1-flash-1017` | 原生 function calling ✅ | supported |
```

**探测方法**：`tool_choice='required'` 强制调用 `ping`，确认 `finish=tool_calls` 即原生 function calling。

**结果**：✅ **通过** — 协议 §17.2 确实绑定 GLM-5.3-Flash（非 OpenPangu），探测通过、入库 supported。

---

### 2. 裁判 ≠ 运动员（Judge L2 与 Act 不同家族）

**协议证据**（`_v55-part3.md` §17.2 末段）：

> - **裁判 ≠ 运动员**：Judge L2（GLM-5.3-Flash）与 Act（SenseNova）不同家族，满足独立性；原绑定 OpenPangu-2.1-Pro 探测 403 已换为 GLM-5.3-Flash（探测通过）。

**模型家族对比**：
- **Act 执行**：SenseNova-6.9-Flash（SenseTime / 商汤 · SenseNova 家族）
- **Judge L2 语义判**：GLM-5.3-Flash（智谱 AI · GLM 家族）

**家族独立性验证**：
- **Act** = `raccoon/sn-sensenova-6-9-flash`（前缀 `sn-` 即 SenseNova）
- **Judge L2** = `raccoon/sn-glm-5-3-flash`（前缀 `glm-` 即 GLM）
- **制造商**：SenseNova（商汤）vs GLM（智谱）— 不同公司、不同模型架构

**结果**：✅ **通过** — Judge L2（GLM）与 Act（SenseNova）确为不同家族，满足「裁判 ≠ 运动员」独立性要求。

---

## 轮 80 vs 轮 80b 结论对比

| 验证点 | 轮 80（错误结论） | 轮 80b（重验正确） | 原因 |
|---|---|---|---|
| **Judge L2 绑定** | OpenPangu-2.1-Pro（403） | GLM-5.3-Flash（探测通过） | stale 输入读旧 `_v55-part3.md`（未换模型） |
| **协议指定组合** | SenseNova/OpenPangu/Deepseek | SenseNova/GLM/Deepseek | v5.5 已换 GLM，轮 80 未察觉 |
| **裁判独立性** | OpenPangu vs SenseNova（不同） | GLM vs SenseNova（不同） | 仍满足「裁判 ≠ 运动员」 |
| **探测状态** | 403（失败） | ✅ 探测通过（supported） | 轮 80 报告 403 过时状态 |

## 最终结论

**轮 80 的 §17.2 验证结论因 stale 输入而错误**：
- 误判 Judge L2 = OpenPangu-2.1-Pro（实际 v5.5 已换 GLM-5.3-Flash）
- 误报「协议指定 SenseNova/OpenPangu/Deepseek 组合」
- 误报「Judge L2 403」过时状态

**轮 80b 重验纠正**：
1. ✅ **§17.2 当前模型绑定**：Judge L2=GLM-5.3-Flash（`raccoon/sn-glm-5-3-flash`，原生 function calling、ctx ≥128K，✅ 探测通过换自 OpenPangu 403）；五行绑定与中继一致；入库 `supported`
2. ✅ **裁判 ≠ 运动员**：Judge L2（GLM-5.3-Flash）与 Act（SenseNova）不同家族，满足独立性

**协议状态**：v5.5 协议正文正确，无须修改。

---

token 账：本轮 prompt=114104 / completion=1377（来源：session_r80b.jsonl summary）