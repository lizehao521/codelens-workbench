# 轮 140（R140-C1）M2 只读对抗复核 · 记录方

> 范围：`d761f46`（基线）→ `faecb0d`（三笔：`f7588a6` C1 / `13cec71` 五轮总账与四闸真读数 / `faecb0d` 主日志摘要）。
> 会话 `0e8db800-2e24-4401-9bd6-56a6c21d0ed7`（`dual-r140-b.log`，700 调用，7498.3s，`finishReason=stop`）；a 段 `fd5d44f1` 被宿主批量回收作废（44 调用，无提交）。均 `hundred-milion-seek/deepseek-v4.1-flash-free`，native 通道、`reasoning_effort=high`、`REVIEW_TIMEOUT_MS=60000`，直连 magpie 3425。
> 方式：只读复核 + 独立复跑取证；不改判据、不动断言语义、不抬 ceiling。

## 结论

**通过。P0=0 / P1=0 / P2=2（只记录）/ P3=2（只记录）。**

## 核对项

| 项 | 复核动作 | 结果 |
|---|---|---|
| 提交边界 | `git show --stat` 三笔 | C1：10 文件 +1532/−15（源码 `update.service.ts` 24 行变更、**392 行零净增**、新判据 87 行、文档五件及账本）；收口两笔纯记录（3 文件 +66/−1、1 文件 +7）。每笔独立 commit，未 amend；`.tmp-r134/` `.tmp-r136/` 未入提交 |
| 判据是否放宽 | 读 `server/tests/policy-empty-spin-gate.test.ts` 全文 + `git show f7588a6 -- server/src/services/agent/update.service.ts` | 新判据 6 例含**反向锚 3 例**（新经验、阈值变化、`setLessonStatus` 保守放行均照常产版本），闸不过宽；`commitVersion` 单调性守卫未动；`policyContentEqual` 复用现成纯函数；`sourceJudgment` 归一化未动；未改松既有断言 |
| 根因与自用痕迹真实性 | 读 `.tmp-r136/out/r140-dogfood.json` + `docs/review/round140-rsi-round.md` | 真实库只读副本：`policy_versions` **111 行 / 4 种内容 / 107 冗余（96.4%）**，四组同内容版本区间与文档逐项一致；重放重复 fail 判据版本 111→111、返回 null、verdict=`no-empty-version` |
| 靶区判据复跑（M2 独立） | `vitest run tests/policy-empty-spin-gate.test.ts` | **6/6 passed**（0.875s）；HEAD 3 红 → 6/6 判据先行有据 |
| 四闸复跑（M2 独立） | 四脚本，`--base=d761f46` | change-forms **8/8**（F3/F4 1/1/F7 1/1/F5 12 张单回滚点合规）；value **6/6（36 条）**；file-size 0 越线；code-shape 686 文件 0 违规 |
| 轮末全量（M2 P2-1 硬项） | 读 `.tmp-r136/out/r140-{base,final}.{rc,summary.json}` | 开工 653/4860/4858/2/0（525.483s）→ 终版 **654/4866/4864/2/0（532.003s，rc 0）**；+1 文件 +6 用例 = 唯一新增 `policy-empty-spin-gate.test.ts` 6 例，自洽，H4 保持达标 |
| 五轮总账核对 | 读 `docs/review/five-round-summary-r136-140.md` + `RSI-REVIEW-LOG-NEW.md` 五轮总账段 | 6 张变更单（修复 5 + 精炼 1）全绿、5 个新判据文件 / 31 新用例、ceiling 零抬升；如实登记轮 136/137 轮末全量 **UNEXEC**、H1 UNEXEC / H2–H3 未达 / 仅 H4 达标、不进入 §14.2；每轮四闸与全量读数与账本一致 |

## 发现（只记录，不阻塞验收）

- **P2-1**｜R140-C1 只堵「未来写入」的空转，**不清理历史 107 条冗余版本**（append-only 账本不可改），`policy_versions` 存量仍为 111 行 / 4 种内容；压缩需另立清理单，已入 backlog S1。
- **P2-2**｜`agent.verify --package=root` 的 `check:config` FAIL：`server/.env` 的 `TRIAL_BASE_URL=http://127.0.0.1:3425/v1`（本机 magpie）与源码内置 `http://1.92.150.5:8787/v1` 不一致。属本机配置事实而非本轮引入，未动，入 backlog S8。
- **P3-1**｜C1 提交纳入 `.self-upgrade/backlog.json`（+1298 行）与 `ledger.jsonl`/`rejections.jsonl` 运行痕迹，与「运行痕迹与变更单分离」的理想惯例相比体积偏大；内容可追溯、未影响判据与产物完整性。
- **P3-2**｜轮 140 会话 b 段 700 次调用 / 2794 万 token，`errorCount=64` 主要为复核误拦（确认过期 / underestimated），0 上游空响应错误；a 段被宿主批量回收作废已如实登记。

## 与轮次纪律的核对

- 五轮连续编号 136–140、上一轮验收绿才开下一轮 ✓；每单一件事、独立 commit（实现与收口/总账分离）✓；判据先行红→绿且含反向锚 ✓；`update.service.ts` 392 行零净增、ceiling 未抬 ✓；五轮总账诚实标注 UNEXEC/未达项、不夸大 H1–H3 ✓；末轮 12 片全量零红 H4 达标 ✓；四闸独立复跑全过 ✓；未改判据、未改松断言 ✓。
