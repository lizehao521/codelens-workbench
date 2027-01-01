# 轮 137（R137-C1）M2 只读对抗复核 · 记录方

> 范围：`a40464f`（基线）→ `69708a3`（R137-C1，唯一一笔）。
> 会话 `dfa6fb2a-2206-48b1-ae7a-19e17927b54d`（`group/group`）；有效运行 19m29s（1169s，124 次调用，finishReason=stop，fileChangeCount 15 / irreversible 61 / error 0）。
> 方式：只读复核 + 独立复跑取证；不改判据、不动断言语义、不抬 ceiling。

## 结论

**通过。P0=0 / P1=0 / P2=2（只记录）/ P3=3（只记录）。**

## 核对项

| 项 | 复核动作 | 结果 |
|---|---|---|
| 提交边界 | `git show --stat 69708a3` | 1 笔提交、9 文件：`dispatch-fidelity.mjs` +39（新增纯函数 `pickProbeModel`）、`self-upgrade-loop.ts` ±12（1011→1011 净 0）、新增判据 1（7 例）、轮 137 文档 4（`RSI-REVIEW-LOG-NEW.md` / `ledger-rounds.md` / `round137-rsi-round.md` / `CAPABILITY-LEDGER.md`）、`value-check.json`（32 条）、`.self-upgrade/ledger.jsonl`（+1 后台行）。无既有测试/脚本改动，未 amend |
| 判据是否放宽 | `git show --name-only 69708a3` | 既有 `server/tests/**` 与 `server/scripts/**` 既有文件零改动（`dispatch-channel-fidelity.test.ts` 35 例字节级零改动）；无 `.skip/.only/.todo` |
| C1 代码 diff | 读 `pickProbeModel` 全文 + loop 第二跳 5 处行内替换 | 三条口径实现正确：①列表空/主模型空/主模型在列表 → 原样；②主模型不在且候选命中 → 候选里第一个在列表的（只从候选挑，不拿 served[0]）；③都不命中 → 仍用主模型让 404 原样暴露。`switched=true` 必写进 reason 留痕；404 reason 带「（模型 X）｜上游服务 N 个 ID」；行数棘轮净 0，未抬 ceiling |
| 靶区判据复跑（M2 独立） | `npx vitest run probe-model-selection / dispatch-channel-fidelity / file-size-ratchet` | **7/7 + 35/35 + 33/33 = 75/75 passed**，与提交主张一致 |
| 四闸复跑（M2 独立） | 根目录 `scripts/check-{change-forms,value,file-size,code-shape}` | change-forms **8/8 PASS**（F3 本轮未 SKIP——轮 136 P2-1 的单行规范格式修正得到验证）；value 6/6（32 条）；file-size 0 越线；code-shape 686 文件违规 0 |
| 自用痕迹真实性 | 读 `.tmp-r136/out/r137-dogfood-{before,after,switch}.json` + 各模式隔离 ledger | 三组对照与提交/轮文档一致：before 精确复现生产 404 reason；after 仍 404 但 reason 带上游 2 个 ID；switch 预检通过（`chat 200｜探针换用候选 group/group`）→ `filterServableRotation` 首次执行（剔除 1）→ ledger 0 行 aborted |
| S1 可操作结论（M2 实测） | 生产根目录直跑 `tsx scripts/self-upgrade-loop.ts --no-propose --no-author --no-adopt --no-auto`，注入 `RSI_MODEL_ROTATION=…,group/group` | **预检通过**：`上游可达 …/models HTTP 200 / chat 200｜探针换用候选 group/group`、`换模型候选剔除 1 个`、`待办 0 题`、生产 ledger 0 行新增 aborted。S1 结论成立 |
| 运行时复核钩子读数 | 解析 `dual-r137-a.log` 的 `review_result` | **95 次：84 unexec / 11 confirmed**（unexec 率 88%，轮 136 为 67/73=92%）；unexec 原因恒为「复核输出不是可解析的 JSON，按未执行处理」，`completionTokens` 恒 400（截断特征）——S9 实锤 |

## 发现（只记录，不阻塞验收）

- **P2-1**｜轮末 12 片全量 UNEXEC（H4 未达）——连续第二轮。开工基线的 2 条假红已定向复跑归零，但含本单终版的轮末全量仍未跑成。轮 138 必须把「轮末全量回归」列为收口硬项。
- **P2-2**｜8080 主实例 env 尚未永久加 `RSI_MODEL_ROTATION`（S1）。M2 已在生产根实测预检通过；调度器当前 `RSI_SCHEDULER_ENABLED=false`，短期不会新增 aborted 行，但实例 env 落地后才能让 `scheduler/trigger` 真正跑通自主提议链（下轮验证项）。
- **P3-1**｜复核钩子 84/95 unexec、completionTokens 恒 400 截断（S9）——对抗验证在当前模型下近似未启用。轮 138 首选靶区：复核输出的 token 上限 / JSON 输出形态。
- **P3-2**｜`.self-upgrade/ledger.jsonl` 18:02:37Z 新增 1 行 aborted（旧 reason 格式，无「（模型 X）」后缀），为修复落盘前的后台调度产出，提交信息已登记；非新缺陷。
- **P3-3**｜`dispatch-fidelity.mjs` 头注释（`filterServableRotation` 上方「主模型刚被 chat 探针实证可用，永远保留」）在 R137 修复后前提再次失真——探针现在可能换用候选，主模型不一定被实证。候选入轮 138 低成本注释订正（与 S5 同类：只记录不改既有断言，但注释可修）。

## 与轮次纪律的核对

- 每轮 1 张变更单 ✓；独立提交 ✓（`69708a3`）；上一轮（136）M2 通过后开工 ✓；打回 1 次为行数棘轮自检，处置正确（压回净 0 而非抬 ceiling）✓；判据放独立新文件而非追加既有文件 ✓（`dispatch-channel-fidelity.test.ts` 331 行上限未破）。
