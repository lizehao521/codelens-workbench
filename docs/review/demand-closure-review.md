# 需求侧闭环 · L3 进化与落地记录（2027-01-01 · R143-C1）

> 来源：用户实证观察「已经 RSI 100 多轮，CodeLens 好像还不摸清楚自己哪里需要、哪里不需要」，并裁定「需求侧闭环单独提，按这个来」；随后指定「@进化策略引擎 先把这个进化一遍，根据全部代码量进行」。
> 引擎版本 v1.7.1（含 `target_preflight` 硬闸）；策略命中 `pattern-002/014/024/026`、签名 #2/#3/#5/#6；执行方式：记录方 M2 本地落地（8080 已被宿主回收，不依赖上游）。

## ① L3 竞技场（六维三档，禁小数）

| 候选 | 策略注入 | 可行性 | 效果 | 风险 | 成本 | 创新 | 回滚 |
|---|---|---|---|---|---|---|---|
| **① 全代码量需求侧快照 + 「不需要」判据闸** | 第一性原理 + 归纳推理 + 预尸检 | 强 | 强 | 强 | 强 | 强 | 强 |
| ② gap/能力账本半自动回灌器 | 5Why + pattern-014 | 强 | 强 | 强 | 中 | 中 | 强 |
| ③ 代码量棘轮与结构债收敛读数 | SCAMPER + 对比分析 | 强 | 中 | 强 | 中 | 中 | 强 |

必要否决项（`target_preflight` / 可回滚性）均通过。**🥇 ① > 🥈 ② > 🥉 ③**；按用户「按这个来」直接落地 ①，并为 ② 预留快照输入接口（② 作为下一刀候选，不混跑）。

## ② 开工 `target_preflight` 实查与全代码量基线

- 工作根 `C:/Users/Admin/Desktop/codelens-workbench` 可达（HEAD `894dc42`）；引擎侧 `SKILL.md` v1.7.1 / `gene-pool.md` 可达；最早到期 2027-01-08 未到 → 时效类交付出局。
- **全仓代码量（`git ls-files` 实测）**：跟踪文件 **3287**，代码文件 **2050**，代码总行数 **263,910**；`server/src` 594 文件 / **86,170 行**，`server/tests` 613 文件 / **82,263 行**，`client/src` 149 文件 / 22,830 行；测试文件 798 / 103,644 行，**测试/源码行数比 1.20**。
- **需求侧账本**：`gaps.jsonl` 15 条 / open 12 / 停滞 **12 天**（observability 4 / iteration 3 等）；`CAPABILITY-LEDGER.md` 最近扫描 2026-12-24（轮 54）；`blocked-register.md` 7 条（6 blocked / 1 recovered）；`deferred-queue` 44 条 / 7 到期日；H1 UNEXEC、H2 未达、H3 未达、H4 达标、H5 UNEXEC。

## ③ 落地与核验读数

| 产物 | 内容 | 核验 |
|---|---|---|
| `scripts/lib/demand-necessity.mjs` + `scripts/check-demand-necessity.mjs` | 候选立项判 `NEEDED / NO_NEED / UNKNOWN`；`NO_NEED` 四类（gap 已结 / 已阻塞未恢复 / 已延期未到期 / 判据已覆盖）；无 id 的 gap 行派生稳定 `GAP-xx` | 真实账本正反实查：`GAP-01` → `NEEDED`、`GAP-09` → `NO_NEED`、`G-NOT-EXIST` → `UNKNOWN` |
| `server/tests/scripts/demand-necessity.test.ts` | 7 例，判据先行红→绿（`attribution=human`） | HEAD 红（import 缺失）→ **7/7 绿** |
| `scripts/demand-snapshot.mjs` + `docs/review/demand-snapshot.md` | 全代码量基线 + 账本读数 + 「哪里需要/哪里不需要」机械读数 + H1–H5 收敛触发条件 | `--check` 逐字节一致（2050 文件 / 263910 行 / open 12 / 停滞 12 天） |

- 三闸闭环成形：**需不需要（本单）→ 能不能做（R141-C1 `check-target-preflight`）→ 怎么做（v5.2）**。
- 基因库按 5 步清单回写：快照 `gene-pool.md.20270101-demand.bak` → `pattern-014` 实战栏 + 缺陷池「策略死区·需求侧断流」闭合行。

## ④ 剩余与收敛触发

- **H1 / H5 仍 UNEXEC、H2 / H3 仍 未达**：本单把它们换算成可测读数与复检命令，但**未伪造达标**；后续按 `docs/review/demand-snapshot.md` 第四节的触发条件逐门推进。
- **② 账本回灌器**：已具备全代码量快照输入接口，建议作为下一独立单；在 gaps 与能力账本真正刷新前，需求侧信号仍属半静止。
- **push**：本地 `main` 领先 `origin/main` 12 笔，未推送（未授权，代理曾 502）。
- **终版校准（`f005a00`）**：本单提交新增 4 个代码文件 / 309 行后，快照按终版代码量重算为 **2054 文件 / 264219 行**（跟踪 3293），`--check` 逐字节一致；开工实查 2050 / 263910 保留为历史读数。
