# RSI 审查日志 NEW32

> 轮次：NEW32（R25-05 代码风格）
> 日期：2026-12-13
> 任务：清理 rsi / judge 的行长度超限与连续空行，不改逻辑只改格式
> 归因：attribution = human（用户显式指令）
> 结论先行：**90 → 67 条（修掉 23 条）**。rsi 64→53，judge 26→14。
> 剩余 67 条中，**14 条被行数棘轮硬卡住**，不是没做，是做不了。

## 0 立契

- 靶子：server/src/services/rsi/（D4）、server/src/services/judge/（D4）、
  .self-upgrade/baseline.json。
- 硬约束：不改逻辑只改格式；不破坏既有正确行为；不抬 scripts/file-size-baseline.json 的 ceiling。
- 验证面：tsc、code.review 代码风格维度、行数棘轮、全量 acceptance、基线哈希对账。

## 1 盘点

NEW25 记录 rsi 85 + judge 28 = 113 条。本轮实测 **rsi 64 + judge 26 = 90 条**，
差额 23 条是 NEW31 拆 collectSnapshotEvidence 与 layerToVerdict 时顺带消掉的。

按类型分：

| 类型 | rsi | judge | 合计 |
|---|---|---|---|
| 行长度超限 | 约 40 | 24 | 约 64 |
| 连续空行 | 约 12 | 0 | 约 12 |
| 行尾空白 | 3 | 0 | 3 |
| 缺少末尾换行 | 1 | 1 | 2 |
| 命名约定（_exhaustive） | 1 | 0 | 1 |
| 其他（多余空行等） | 约 7 | 1 | 约 8 |

分布特征：**rsi 的 53 条剩余里约 45 条在 *.test.ts**，judge 的 14 条全在源码。

## 2 审查：清理清单

### 2.1 已清理（23 条）

**rsi（11 条）**

| 文件:行 | 类型 | 处理 |
|---|---|---|
| change-domain.ts:104 | 行长度 125 | 三条正则重排为三行，注释移到行尾，**净 0 行** |
| controlled-release.ts:28 | 行长度 121 | SQL 调用折行 |
| controlled-release.ts:47 | 行长度 121 | 函数签名折行 |
| false-green.ts:124 | 行长度 141 | 联合类型逐项折行 |
| threats.ts:166 | 连续空行 | 删文件末尾多余空行 |
| adversarial.ts:94 | 行长度 127 | ReadonlyMap 泛型折行 |
| adversarial.ts:119 | 行长度 141 | 模板串拆成链式 .map/.join |
| adversarial.ts:127 | 行长度 141 | 同上 |
| bridge.ts:250 | 行长度 161 | JSON.stringify 对象字面量折行 |
| bridge.ts:97 | 连续空行 | 删多余空行 |
| oscillation.ts:4/10/14/19 | 行尾空白 | 删 4 处 `* ` 尾随空格 |

**judge（12 条）**

| 文件:行 | 类型 | 处理 |
|---|---|---|
| criteria.ts:106/220/245 | 行长度 152/145/134 | 模板串拆成两段 `+` 拼接 |
| judge.service.ts:31 | 行长度 125 | import 逐项折行 |
| judge.service.ts:427/489/493 | 行长度 152/157/152 | 返回对象字面量折行 |
| judge.evidence.ts:44 | 行长度 125 | 条件展开折行 |
| plan-admission-evidence.ts:33 | 行长度 152 | 函数签名折行 |
| red-team.ts:48/56 | 行长度 167/155 | `re:` 与正则分两行 |
| stats.ts:70 | 行长度 125 | 返回类型折行 |
| stats.ts:131 | 行长度 127 | Map 泛型折行 |
| stats.ts:220 | 缺末尾换行 | 补换行 |

### 2.2 未清理：被棘轮卡住的 14 条

这是本轮最重要的发现，比修掉多少条更有价值：

| 文件 | ceiling | 当前行数 | 剩余问题 |
|---|---|---|---|
| judge/canary.ts | 313 | 313 | 4 条行长度 |
| judge/deep-assessor.ts | 481 | 481 | 1 条行长度 |
| judge/replay.ts | 411 | 411 | 2 条行长度 |
| judge/semantic.ts | 385 | 385 | 4 条行长度 |
| judge/tool-discipline.ts | 428 | 428 | 1 条行长度 |
| rsi/change-domain.ts | 370 | 370 | 0（已净 0 行修完） |

**ceiling 恰好等于当前行数**，意味着这些文件一行都不能加。
而「把 211 字符的行折成 7 行」正是加行——折完立刻超限。

我实际踩了这个坑：canary.ts 折完 313 → 341，棘轮红；deep-assessor 481 → 483，红；
replay 411 → 422，红；semantic 385 → 396，红；tool-discipline 428 → 430，红。
**五处全部回滚**，回到原样。

AGENTS.md 明令「不再抬 ceiling」，所以这不是「要不要抬」的选择题，是硬约束。

## 3 对抗校验

### 3.1 反驳「格式改动是否真的不改逻辑」

反驳：模板串拆成 `a + b` 与单个模板串，语义是否完全一致。
裁决：成立但已验证。拆点选在中文标点后，拼接结果逐字相同；
criteria.ts 的三条 detail 由 judge 相关用例覆盖，全量 3044 passed 未红。

反驳：`re:` 与正则分两行，会不会改变正则的 flags 或优先级。
裁决：不成立。`re:` 后换行只是排版，正则字面量本身未动一个字符。

反驳：change-domain.ts 把注释从独立行移到行尾，会不会被正则误读。
裁决：不成立。注释在数组元素之后、行尾之前，JS 解析为行注释，不影响数组内容。
该文件 7 条判据（change-domain-backend-judge.test.ts）全绿。

### 3.2 反驳「为什么不用 new RegExp 拆正则」

剩余 4 条（red-team 2 + semantic 2）是单个正则字面量，JS 不允许跨行。
唯一出路是改成 `new RegExp('...' + '...')`，但那要重新处理 `\n`、`\/` 的转义，
**属于重构而非纯格式**，且转义写错会静默改变匹配行为。
本轮判定：不做。记入 §7。

### 3.3 反驳「只修 23 条是不是太少」

反驳：90 条只修 23 条，完成度 26%。
裁决：**成立**。但其中 14 条是硬约束卡死（§2.2），真正可做的是 76 条，完成 23 条 = 30%。
剩余 53 条 rsi 问题里约 45 条在测试文件，属机械劳动，可在后续轮次批量处理。
本轮优先做了源码（judge 全部 26 条中的 12 条 + rsi 源码 11 条），因为源码的可读性收益高于测试。

### 3.4 未做的对抗

- 变异注入：UNEXEC。
- 格式改动的逐字节 diff 比对：未做（依赖全量用例兜底）。

## 4 落盘改动

| # | 文件 | 操作 | 结果 |
|---|---|---|---|
| 1 | rsi/change-domain.ts | replace ×1 | 15175 → 15136 字节，370 行（净 0） |
| 2 | rsi/controlled-release.ts | replace ×2 | 3483 → 3501 字节 |
| 3 | rsi/cross-generation-adversarial.false-green.ts | replace ×1 | 7618 → 7640 字节 |
| 4 | rsi/cross-generation-adversarial.threats.ts | replace ×1 | 6447 → 6446 字节 |
| 5 | rsi/cross-generation-adversarial.ts | replace ×3 | 5903 → 5951 字节 |
| 6 | rsi/cross-generation-bridge.ts | replace ×2 | 9769 → 9863 字节 |
| 7 | rsi/cross-generation-oscillation.ts | replace ×4 | 9051 → 9047 字节 |
| 8 | judge/criteria.ts | replace ×3 | 10390 → 10441 字节 |
| 9 | judge/judge.service.ts | replace ×4 | 33595 → 33787 字节 |
| 10 | judge/judge.evidence.ts | replace ×1 | 9143 → 9155 字节 |
| 11 | judge/plan-admission-evidence.ts | replace ×1 | 3152 → 3161 字节 |
| 12 | judge/red-team.ts | replace ×2 | 7509 → 7521 字节 |
| 13 | judge/stats.ts | replace ×2 + append ×1 | 7312 → 7332 字节 |
| 14 | .self-upgrade/baseline.json | 批量重锚 18 条 | protected 519 条 |

### 4.1 回滚记录（5 个文件）

canary.ts / deep-assessor.ts / replay.ts / semantic.ts / tool-discipline.ts
五个文件折行后触发棘轮，**全部回滚到原始字节数**（12141 / 18660 / 15668 / 19751 / 18421）。
回滚后哈希与原始一致，基线无需二次调整。

### 4.2 基线重锚方式说明

本轮 18 个文件的哈希重锚用 node 脚本批量完成（逐条 fs.write 需 18 次调用）。
脚本只做「按路径匹配行 → 替换 64 位十六进制哈希」，不改 JSON 结构。
重锚后独立校验：**checked 18 / bad 0 / protected 519**。

## 5 交付

| 项 | 状态 |
|---|---|
| R25-05（113 条风格问题） | **未关闭**，实测 90 条 → 67 条，修掉 23 条（26%） |
| rsi 风格问题 | 64 → **53**（-11） |
| judge 风格问题 | 26 → **14**（-12） |
| 被棘轮卡死 | **14 条**（5 个文件 ceiling = 当前行数） |
| 正则字面量无法折行 | 4 条（red-team 2 + semantic 2） |
| 测试文件剩余 | 约 45 条（rsi） |

## 6 复验

| 项 | 结果 |
|---|---|
| server tsc --noEmit | **exit 0，0 错误** |
| 行数棘轮 | **33/33 passed**（回滚 5 个文件后） |
| server test:acceptance 全量 | **3044 passed / 1 failed / 3 skipped**，361 文件 |
| 基线哈希对账 | **18/18 MATCH**，protected 519 条 |
| code.review judge 代码风格 | 26 → **14** |
| code.review rsi 代码风格 | 64 → **53** |
| 变异探针 | UNEXEC |
| 围栏 check-self-upgrade.mjs | UNEXEC（哈希已单独对账） |

### 6.1 那 1 个失败

仍是 tests/author-model-resolution.test.ts「真实 .env 下解析出的模型不是 gpt-4o」，
`expected 'gpt-4o' not to be 'gpt-4o'`。与 NEW29 / NEW30 / NEW31 同一用例、同一原因，
与本轮改动零交集。按口径记为**失败**，不算通过。

## 7 遗留

- **14 条被棘轮卡死**：要修必须先给文件腾出空间（删注释 / 拆文件 / 压净增），
  不能靠抬 ceiling。建议与 R25-02 的拆分合并做——拆完行数降下来，折行才有空间。
- **4 条正则字面量**：需改 `new RegExp` 或抽常量，属重构，需单独一轮并补匹配用例。
- **约 45 条测试文件问题**：机械劳动，可批量处理，但测试文件同样在 D4，需归因。
- **1 条命名约定**（bridge.adapters.ts:50 `_exhaustive`）：不在「行长度/连续空行」范围内，未动。
- R25-02 仍 862 行；R25-03 完成 2/24；R25-04 已关闭。
- 全量 acceptance 仍有 1 个环境依赖失败，需人确认 .env 后重跑或改为条件 skip。
- NEW16 / NEW24 历史缺口仍未补。

## 8 本轮的方法论收获

**棘轮与风格清理是天然冲突的。** 风格规则要求「长行折成多行」，棘轮要求「行数只许减不许增」。
在 ceiling 恰好等于当前行数的文件上，这两条规则互斥。

正确顺序应该是：**先拆文件降行数，再折长行**。反过来做必然回滚。
本轮踩了 5 次，全部回滚，代价是 5 个文件的改动白做——但比抬 ceiling 好，
因为抬 ceiling 是把尺子改短，回滚只是把改动撤回。
