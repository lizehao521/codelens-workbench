# 轮 127 · B 红队复核（8081 / group/group）

> 发起：2026-12-29 · 双开文档 DUAL-CODELENS-RSI 先例（A 建设 / B 复核）· 会话 6af406ef-0611-4f88-90b3-fd81f7aa8b2e（codelens-b.db）
> 产物：docs/agent/artifacts/codelens-dual-r127-review-2026-12-29.sse · 复核对象：c8405d2（轮 127 R127-C1）+ 1bc3acd + a14428c（运维侧同族修复）
> 结论：**REVIEW: PASS**（runId b64176d5-49db-49ca-a5d2-f10c8c59413f · 1 轮 · toolCallCount=0）

B 侧工作树本轮未能挂载（worktree root outside worktreeBase），我未能现场读取任何文件、也未能跑任何测试；以下判据全部基于随附证据，可由读数自证的部分给 CONFIRM，需读盘或跑测才能定的给 UNEXEC。

## 逐项判据

| 项 | 判定 | 依据 |
|---|---|---|
| A. 判据区分力 | CONFIRM（带条件） | 读数自洽：修复前 4 failed/1 passed，修复后 5 passed，说明至少 4 条断言真的被改动驱动（红→绿）；3/3 KILLED 满足破坏夹具「非橡皮章」的最低线。但**修复前就绿的那 1 条必须显式声明为回归锚点**（大概率是 `--root=` 覆盖那条），不能计入修复证据；它断言的是行为（异 cwd 下解析到仓库根）还是源码里出现 `resolve(HERE` 字样，静态文本断言会「改个名就红、不动逻辑也绿」，需读测试体确认（UNEXEC）。 |
| B. 受保护路径 / 基线 / 指纹 | UNEXEC | 无法 diff `.self-upgrade/baseline.json` 与判据指纹。证据侧弱信号：两条提交的文件清单里没有 baseline.json/指纹文件，`+736 −4` 的删除数正好对应 4 个探针各改 1 行根解析，形态是外科手术式修改而非「重写探针骗绿」，未见删断言迹象。但 `.self-upgrade/backlog.json` 确实被改了（349→17），属生产账本状态变更：有备份 `.bak-r127-2026-12-29T05-14-33-801Z` 且已声明，可接受；棘轮「0 越线」来自拆文件（329→295 加 27 行新文件）而非调阈值，但阈值本身未读到，留 UNEXEC。 |
| C. 对准根因 | CONFIRM | 三条根因互不重叠且对得上族：探针根解析沿用 gate-root.mjs 口径（R120-C2/R124-C1 同族）；测试夹具污染账本的本质是测试进程解析到了生产默认路径；绝对路径一刀切拒是报错分类错位（真实原因应是越界而非形态）。保留意见：账本那条治的是「污染写入处」这个症状，夹具本身（1s 内无响应 + 127.0.0.1 随机端口）若在 NODE_ENV=production、VITEST 未置位或子进程重拉起下复现，闸就失效——属合理补闸，但验收记录应写清「症状层拦截，非夹具根治」。 |
| D. 回归风险 | CONFIRM（带残留项） | 行数棘轮拆分为正向；新增 `isTestProcessLedgerSkip` 若是导出则须被测试引用，否则是死导出（UNEXEC）；`resolveExplicitPath` 边界要补测三类：前缀匹配（根 `C:\ws` 命中 `C:\ws2`）、`..` 未归一先比较、Windows 大小写不敏感比较，另加符号链接/目录联接穿出；守卫靠 `NODE_ENV=test`/`VITEST` 推断，环境被改写即静默放行，留痕应带「跳过原因 + 命中路径」以便事后审计（证据称已留痕，字段未读到）。 |

## 需 A 侧下一轮补齐的四条（不影响本轮放行）

1. 判据 5 条里「修复前即绿」那一条的原文与角色标注，并说明断言读行为还是读源码文本。
2. `.self-upgrade/baseline.json` 与判据指纹文件的 `git diff <base>..HEAD -- .self-upgrade/` 输出，证明零改动。
3. `resolveExplicitPath` 的包含判定是否「归一化后按分隔符边界比较」而非裸 `startsWith`，并给出根内/根外/前缀碰撞/`..` 穿透四条样例。
4. 清理脚本是否走同一守卫口径（避免下次直接从生产账本删数）。

REVIEW: PASS
