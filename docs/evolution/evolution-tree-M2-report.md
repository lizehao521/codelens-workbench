# T-09 进化树 fit 留痕 · M2 对抗互审闭环报告

> 日期：2026-12-30 · 归因：attribution=human（用户指令「接着做 T-09 进化树 fit 留痕」）
> 产物：`scripts/evolution-tree.mjs`（256 行）、`scripts/evolution-tree.test.mjs`（254 行 / 29 条测试）、`docs/evolution/evolution-tree.json`（4 节点）
> 状态口径：工具实跑与门禁已执行；fit 公式中的改动数来自真实 M2 批次变更单读数，未做产品侧实跑的项标 UNEXEC

## 编排（M2 分文件实施 → 交叉审查 → Lead 集成）

- Review-A（外循环·产品线视角）：实现 `scripts/evolution-tree.mjs`（纯函数 `computeFit / validateTree / addNode / renderTree` + 手写 CLI `init / add / check / render`）。
- Review-B（内循环·内核视角）：按共享契约独立编写 `scripts/evolution-tree.test.mjs`（node:test + node:assert/strict，13 条破坏夹具 + CLI 临时目录集成）。
- 两代理互换只读审查，按真实签名与项目惯例裁决归属，Lead 修复后重跑 29/29 全绿。

## 交叉审查发现与裁决

| 级别 | 发现 | 归属与裁决 |
|---|---|---|
| P0 | `addNode` 拒绝时返回错误数组，测试 4 条 `assert.throws` 失败（not ok 19–22） | **改工具**：项目操作型输入守卫惯例为 `throw new Error`（`scripts/lib/changelog.mjs:128` 等）；整树校验 `validateTree` 仍返回错误数组，避免成功返回 Tree / 失败返回 `string[]` 的联合类型误写盘 |
| P0 | CLI `check` / `render` 忽略 `--in`，回落到默认路径（not ok 25） | **改工具**：读命令支持 `--in`（`--out` 作回退别名）；`--in` 与 `--out` 同时给出且不等值时抛错，防「读 A 树写 B 树」 |
| P1 | 注释称「total=0 仅 seed 允许」，但非 seed 零改动节点仍通过 `validateTree` / `addNode`，可伪造 fit=0 留痕 | **改工具加严**：非 seed 要求 `passed + failed + skipped > 0` |
| P1 | 测试 `check` 断言 `/ok\|valid\|通过\|0/i` 过宽，且漏「seed 仅由 init 生成」等夹具 | **改测试**：断言收紧为 `/^PASS: 2 nodes, frontier=cli-c1$/m`，补 4 组破坏夹具 |
| P2 | `GRAFT_RE` 把 `x` 同时当分隔符与合法字符，`graft:AxBxC` / `graft:AxxB` 误判合法 | **改工具**：收紧为 `^graft:([A-WY-Za-wy-z0-9_-]+)x([A-WY-Za-wy-z0-9_-]+)$`，`x` 只作分隔符 |
| P2 | `renderTree` 对损坏树静默丢节点 / 丢 FRONTIER 标记 | **改工具**：渲染入口先 `validateTree`，非法树抛错 |
| P2 | 旧文档 `skills/dsh/skills/hermes-evolution-team/SKILL.md:200` 仍写 `{nodes:[], edges:[], frontier:[], stale_count:0}`（数组 frontier），与 T-09 单指针字符串冲突 | **仅留痕，本轮不改 skill 文件**：列为后续文档同步项（该目录人所有，不扩大改动面） |

## 契约与验证

- `fit = clamp(round(((通过数 - 失败数×2) / 总改动数) × 1000) / 10, 0, 100)`，总改动数 = `passed + failed + skipped`；`skipped` 计入分母但不加分、不罚分。
- 树结构：`{version:1, frontier:"<id>", nodes:[{id,label,fit,branch,parent,passed,failed,skipped,createdAt,evidence}]}`，`frontier` 单指针；分支 `seed | frontier-grow | prune-recover | graft:AxB`。
- 判据/破坏夹具：`node --test scripts/evolution-tree.test.mjs` → **29/29 PASS**（含伪造 fit、重复 id、悬空 parent、自父/环、多 seed、非法 branch、frontier 缺失/数组、version≠1、负与非整数计数、不可变性、CLI 集成与读写分离拒绝）。
- 门禁：`check:file-size` PASS（1718/1718，两新文件 256/254 行 ≤300）· `check:value` 6/6 · `check-doc-refs` 9/9 · `check:ledger` 8/8 · `check:manual-drift` PASS。

## 进化树实跑留痕（自用验用）

由 CLI 自身 `init → add ×3 → check → render` 写入 `docs/evolution/evolution-tree.json`：

```
ROOT(root,0)
└─ child(m2-b1,100)
   └─ child(m2-b2,100)
      └─ child(m2-b3,100) ← FRONTIER
```

- `m2-b1`：8 张变更单（T-01~T-08），fit=100，证据指向 `docs/prompt-book/v5.5-M2-phase1-proposal.md`。
- `m2-b2`：6 张变更单（P1/P2 遗留闭合），fit=100，证据指向 `docs/prompt-book/v5.5-M2-batch2-proposal.md`。
- `m2-b3`：T-09 工具与 29/29 破坏夹具，fit=100，本节点由 CLI `add` 实跑写入。

> fit=100 表示三批次**最终集成的变更单**均为 0 失败；交叉审查中抓出的 P0/P1 均在集成前修复，未计为失败改动。产品侧实跑（首跑成功率、20 任务基准等）仍 UNEXEC。
