# 轮 139（R139-C1）M2 只读对抗复核 · 记录方

> 范围：`5cbd799`（基线）→ `ba2cb7c`（两笔：`2a1ec3f` C1 / `ba2cb7c` 收口回填）。
> 会话：C1 主体 `812d06fe`（`dual-r139-u.log`，114 调用，`finishReason=circuit_open`）+ 补收口 `79619db8`（`dual-r139-v.log`，90 调用，`finishReason=stop`）；均 `hundred-milion-seek/deepseek-v4.1-flash-free`，native 通道、`reasoning_effort=high`、`REVIEW_TIMEOUT_MS=60000`。
> 方式：只读复核 + 独立复跑取证；不改判据、不动断言语义、不抬 ceiling。

## 结论

**通过。P0=0 / P1=0 / P2=2（只记录）/ P3=3（只记录）。**

## 核对项

| 项 | 复核动作 | 结果 |
|---|---|---|
| 提交边界 | `git show --stat` 两笔 | C1：9 文件 +257/−8（`review.service.ts` +19、`runtime.ts` +4、新判据 99 行、既有 `review.service.test.ts` 版本断言 +1/-1、文档五件）；收口：4 文件纯文档 +19/−6。每笔独立 commit，未 amend；`.self-upgrade/*` 运行痕迹与 `.tmp-r134/` `.tmp-r136/` 未入提交 |
| 判据是否放宽 | 读 `review-reasoning-suppression.test.ts` 全文 + `git diff 5cbd799..2a1ec3f -- server/tests/review.service.test.ts` | 新判据 5 例钉住 system 禁推理 / `/nothink` 后缀 / 版本 r7 / 只喂事实不变式 / 超时归因指向 `REVIEW_TIMEOUT_MS` 且非超时不误标；超时与非超时**仍一律 `unexec`**，未改判通过。既有断言仅版本号期望 r6→r7（prompt 变则版本必变，断言语义「可追溯已知常量」未弱化），`review-truncation.test.ts` 6 例零改动 |
| C1 代码 diff | `git diff` 两源文件 | `review.service.ts`：`REVIEW_PROMPT_VERSION` r6→r7、SYSTEM_PROMPT +1 行禁推理、user 末尾 `\n/nothink`、catch 识别 `AppError.code === UPSTREAM_TIMEOUT` 改 reason 文案（仍 `unexec`）；`runtime.ts`：超时读 `REVIEW_TIMEOUT_MS`（默认 15s，clamp 1s–120s），222→231 / 498→500 行，均未越 300 行上限 |
| 靶区判据复跑（M2 独立） | `vitest run` 三个测试文件 | **17/17 passed**（新 5 + `review.service` 6 + `review-truncation` 6），2.21s |
| 四闸复跑（M2 独立） | 四脚本，`--base=5cbd799` | change-forms **8/8**（F3 1 张单三问齐备、F4 判据先行 2/2、F7 符号命中 2/2）；value **6/6（35 条）**；file-size 0 越线；code-shape 686 文件 0 违规 |
| 自用痕迹真实性 | 读 `.tmp-r136/out/r138-dogfood-r139after.json` | 同一组 facts 6 次：`confirmed ×5 / unexec ×1`（unexec 17%），unexec 1 条 reason「被截断（finishReason=length，completionTokens=2000）」、延迟 27970ms；与提交主张逐项一致。2 条延迟 >15s，诚实读数「生产需 `REVIEW_TIMEOUT_MS≈30000`」 |
| 轮末全量（M2 P2-1 硬项） | 读 `.tmp-r136/out/r139-{base,final,final2}.{rc,summary.json}` | 基线 652/4855/4853/2/0（537015ms）→ 首跑 653/4860/4857/2/1（535497ms）→ **终版 `r139final2` 653/4860/4858/2/0（533405ms，rc 0）**；+1 文件 +5 用例 = 唯一新增判据文件，H4 达标。首跑 1 红为 `bridge-selftest` 60s 超时，隔离 4/4、shard 4 重跑 454/454、全量复跑归零，未改判据/tests，已如实记录 |
| 运行时复核钩子读数（M2 新增） | 解析 `dual-r139-{t,u,v}.log` 的 `review_result` | t 段（默认 15s、thinking=low）：7 次 **4 confirmed / 3 unexec（43%）**；u 段（`REVIEW_TIMEOUT_MS=60000`、thinking=high）：**32/32 confirmed（0%）**；v 段补收口：**24/24 confirmed（0%）**——生产链路上超时归因与可配预算落地后 unexec 归零 |

## 发现（只记录，不阻塞验收）

- **P2-1**｜u 段 114 次工具调用做完实测后，因连续 3 次读取尚未生成的 `.tmp-r136/out/r139final2.rc` 触发 `fs.read` 熔断（`finishReason=circuit_open`）；补收口 v 段 90 调用 `stop` 完成回填，产物零损失。根因是「等待后台回归期间对不存在路径连续重试」，已在补收口提示词写入防熔断纪律（先 `fs.glob`/`fs.list`、不连续重试、不空等），建议下轮纳入执行体常规纪律。
- **P2-2**｜全量首跑 1 例 60s 超时 flaky（`bridge-selftest` 起 `npx tsx` 子进程，3 路并发负载抖动）。复跑归零且未动 tests/，符合判据纪律；但 60s 默认 vitest 超时在 3 路并发边界偏紧，与 S1 残余观测一并跟踪。
- **P3-1**｜生产效果非单变量对照：u/v 段同时启用了 `REVIEW_TIMEOUT_MS=60000` + `--thinking=3` + native 通道，43%→0% 不能单独归因于 R139-C1 的 prompt 干预；prompt 干预的单变量证据仍是 dogfood 6 次隔离实验（100%→17%，软干预）。
- **P3-2**｜`REVIEW_TIMEOUT_MS` 未入 `env.ts` schema（env.ts 469/469 无余量），由 `runtime.ts` 直读；8080 需显式注入该 env 才生效，否则回落默认 15s。入 schema 记 backlog S3。
- **P3-3**｜u 段运行报告 `errorCount=35` 主要为复核误拦（`underestimated` / `确认已过期`）与连败熔断，0 上游空响应/错误；v 段 `errorCount=10` 亦为复核误拦。记录方复核认为未影响判据与产物完整性。

## 与轮次纪律的核对

- 每单一件事、独立 commit（C1 实现与收口回填分离）✓；判据先行、红→绿有据（HEAD 3 红/2 绿 → 5/5）✓；既有断言改动正当联动且声明在变更单内 ✓；底线「截断/超时/垃圾仍 unexec」未动 ✓；轮末 12 片全量回归达标（H4）✓；四闸独立复跑全过 ✓；未改判据、未改 tests/、未抬 ceiling ✓；未提交运行痕迹 ✓；如实记录 flaky 与熔断 ✓。
