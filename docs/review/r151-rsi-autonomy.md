# R151 · CodeLens主动自动RSI自治闭环实测

> 工作基线：`36a5377`（本地 `main` 领先 `origin/main` 1 笔，本轮串行 WIP=1，不 push、不改版本号）。运行时 8080 未重启/未杀；C 阶段另起独立 8094/独立 DB。

## 阶段 A · 补链

状态：代码补链已落地并单测绿；真实上游提名未形成可解析提议，原状态记为 BLK/UNEXEC，不美化为成功。

- 提名预算：目标 ≤28000 字符；消息硬上限 32000；组装后实际消息长度 `8322` 字符（修复前 `.self-upgrade/loop/propose-sse.txt` 原文有 VALIDATION_ERROR，修复前精确长度未落日志，因此原值记 UNEXEC，不猜数）。
- 实跑命令：`cd server && UPGRADE_BASE=http://127.0.0.1:8080 RSI_MODEL=group/group npx tsx scripts/propose-gaps.ts`
- 实跑方式：经受限进程包裹传入等价环境变量；`PROMPT_LENGTH=8322 target=28000 hard=32000`，随后等待上游；60 秒硬超时被终止，未出现 VALIDATION_ERROR，未得到 RESULT 行；因此状态为上游未完成，不伪造 accepted/rejected。
- 另外一次独立 8099 loop 实跑：`npx tsx scripts/propose-gaps.ts`；组装长度 `8322`，上游返回 `nvidia/nemotron-3-ultra-550b-a55b` 不认识（HTTP 404），结果 `no-proposal`；它证明预算不再触发参数校验，但不能证明模型正常提名。
- 提名最多调用上限：本阶段实际外部提名调用两次（8099 404、8080 60 秒超时）；以当前证据停止，不继续密集重试。
- 定向判据：`tests/scripts/propose-guard.test.ts + tests/propose-d1-target.test.ts`，修复后 `29/29`。
- 源码：`server/scripts/lib/propose-prompt.ts` 新增预算纯函数；`server/scripts/propose-gaps.ts` 改为复用预算入口并保留导出兼容；主文件最终行数 563（净减少，不新增行数棘轮）。
- 提交哈希：待 A 提交后补。
- §0.5 外部价值三问：仅本人；30 天调用次数无观测；替代成本低（不修会持续撞 32000 参数校验，替代需人工拼短提示或维护提名）。

## 阶段 B · 造血

状态：UNEXEC（待做）。

提交哈希：UNEXEC。

## 阶段 C · 常开

状态：UNEXEC（待做）。

提交哈希：UNEXEC。

## 四闸（当前阶段逐阶段追加）

- `node scripts/check-value.mjs`：PASS（A 阶段当前 38 条数据面、V2 15 张变更单三问齐备）。
- `node scripts/check-file-size.mjs`：PASS（A 阶段实跑：1666 个文件、0 越线）。
- `node scripts/check-code-shape.mjs`：PASS（0 违规）。
- `node scripts/check-change-forms.mjs --base=36a5377`：PASS（A 阶段代码脚本/测试归类为无 src 改动，判据先行不适用但已记录）。

## 派生校准（A 阶段受源码/测试量影响）

- `demand-snapshot --today=2027-01-02` + `--check`：PASS，2117 文件 / 267858 行。
- `code-debt-snapshot --today=2027-01-02` + `--check`：PASS，89 个超 300 行 / 0 个新增越线。
- `demand-refresh --today=2027-01-02`：初次并行生成后复核红；串行重生成后 `--check` PASS。
- `h2-capability-refresh --today=2027-01-02` + `--check`：PASS。
- `manual-todo-review --today=2027-01-02` + `--check`：PASS。

## UNEXEC / SKIP / BLK 清单

- BLK-A1：8080 上游在本轮 60 秒窗口未正常返回提名，未做第二次模型重试。
- BLK-A2：8099/8099-loop 实跑使用的模型名未被上游接受，HTTP 404，属于上游模型名不认识，不是提示词大小校验。
- UNEXEC-C1：C 独立实例尚未启动、触发、轮询或杀进程（待 C 代码提交后执行）。
- UNEXEC-B1：B 机械缺口派生尚未实现。

R151 落地汇总
