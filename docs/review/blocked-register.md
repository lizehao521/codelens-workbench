# 阻塞项登记账（UNEXEC 阻塞-恢复条件账）

> 维护口径：**人工维护账本**（不是只读派生；对比：`docs/review/deferred-queue.md` 为只读派生）。格式与恢复纪律由 `node scripts/check-blocked-register.mjs --check` 机械核验（判据 `server/tests/scripts/check-blocked-register.test.ts`）。
> 纪律：只登记真实读数；**不预填恢复结果**；`状态` 只允许 `blocked` / `recovered`；转 `recovered` 必须补 `复检读数` + `复检日期`（YYYY-MM-DD），否则判悬空 FAIL。未到期项不得当作今日已交付。
> 与 `docs/review/defects.jsonl`（缺陷负债台账）与 `docs/review/deferred-queue.md`（到期日队列，只读派生）**口径不重叠、不改动历史台账**。
> 阶段③（R142-C1 · 重新进化第二轮）· attribution=human。

## BLK-01 · N-B2 Release 正文/资产与从零最小演示

- 阻塞类型: permission
- 关联单号: N-B2
- 证据（真实读数）: docs/review/reevolve-bac-summary.md 记：v2.88.8 Release 404（不 push 无法创建）；v2.88.7 资产下载 200 已实测；从零演示受沙箱 60s/命令白名单/不得动 8080 限制，UNEXEC
- 恢复条件: 用户授权 push 后创建 v2.88.8 Release 并附正文/资产；从零演示在不受 60s 限制的环境按 README 跑通
- 复检命令: gh release view v2.88.8 -R lizehao521/codelens-workbench
- 责任方: 用户（授权与执行环境）
- 最近恢复触发点: 用户发话授权 push
- 状态: blocked

## BLK-02 · 引擎侧靶区 N-C1/N-C2/N-C3 与 audits/baseline.jsonl 不在本工作根

- 阻塞类型: target_missing
- 关联单号: N-C1, N-C2, N-C3
- 证据（真实读数）: fs.glob 实测命中 0：**/check_engine.py、**/pattern-005.md、**/pattern-006.md、**/baseline.jsonl；进化策略引擎/、gene-pool/ 不在本工作根（不以邻近目录顶替）
- 恢复条件: 引擎侧文件被迁入本工作根或授权目录（target-preflight 可解析）后重派
- 复检命令: git ls-files | grep -E "check_engine\.py|pattern-00[56]\.md|audits/baseline\.jsonl"
- 责任方: 本人（迁入靶区）
- 最近恢复触发点: 靶区迁入工作根/授权目录
- 状态: blocked

## BLK-03 · N-C4 到期当日复核（最早到期 2027-01-08）

- 阻塞类型: not_yet_due
- 关联单号: N-C4
- 证据（真实读数）: docs/review/deferred-queue.md：44 条 deferred / 7 个到期日，最早 2027-01-08（8 条）；今日 2027-01-01 无到期项；到期日机械兜底已存在（check-defects D5 报 expired）
- 恢复条件: 到 2027-01-08 当日运行 check-defects 看 overdue 并逐条复核；未到期不作今日交付
- 复检命令: node scripts/check-defects.mjs --today=2027-01-08 --json
- 责任方: 本人（到期日复核）
- 最近恢复触发点: 2027-01-08
- 状态: blocked

## BLK-04 · check:config FAIL（本机 server/.env TRIAL_BASE_URL 与源码内置不一致）

- 阻塞类型: local_config
- 关联单号: S8
- 证据（真实读数）: agent.verify --package=root FAIL：server/.env 的 TRIAL_BASE_URL=http://127.0.0.1:3425/v1 与源码中的 http://1.92.150.5:8787/v1 不一致（本机 magpie 配置事实）
- 恢复条件: 本机 .env 与源码内置上游地址对齐（或用户确认本机配置口径后按变更单处理）
- 复检命令: npm run check:config
- 责任方: 本人（本机配置）
- 最近恢复触发点: 本机 .env 改回与源码一致
- 状态: blocked

## BLK-05 · GitHub 远端推送（代理 502，本地 main 领先 origin/main）

- 阻塞类型: network
- 关联单号: 推送链（PUSH）
- 证据（真实读数）: 代理 502（CONNECT tunnel failed）；入账时 git rev-list --count origin/main..main = 6（本阶段③提交后 +1）
- 恢复条件: 代理恢复且用户授权 push 后执行 git push origin main
- 复检命令: git ls-remote origin HEAD
- 责任方: 用户（网络/授权）
- 最近恢复触发点: GitHub 代理恢复
- 状态: blocked

## BLK-06 · 外部价值读数（仍记 UNEXEC）

- 阻塞类型: external_value
- 关联单号: N-B1, N-B2
- 证据（真实读数）: docs/review/value-check.json project 段：外部使用方=0（仅本人；尚未声明不做对外）；按主题落地单纪律外部价值记 UNEXEC 直到真的有人下载/提问
- 恢复条件: 出现真实外部使用方读数（下载/提问/外部系统接入）后改拍
- 复检命令: node scripts/check-value.mjs --project
- 责任方: 外部（真实用户行为）
- 最近恢复触发点: 首个外部下载/提问
- 状态: blocked

## BLK-07 · 模型基线对照（R-NEXT2-②）上游模型池不可用

- 阻塞类型: target_missing
- 关联单号: R-NEXT2-②
- 证据（真实读数）: docs/review/model-baseline-20270101.md：group/group、auto/deepseek-v4.1-flash-free、opencode-zen/deepseek-v4.1-flash-free 串行探测均 HTTP 404 UNEXEC（路由组已撤 / 该 provider 不再服务 / OpenCode Zen switched off）；换池前另遇 OpenCode Zen 429 Free usage limit reached 与商汤 200109 临时限制
- 恢复条件: 用户在 magpie Providers 启用可服务模型并给出 model id 后重跑基线脚本复算
- 复检命令: node scripts/model-baseline.mjs --models=<新模型id> --out=docs/review/model-baseline-20270101.md
- 责任方: 用户（模型池配置）
- 最近恢复触发点: 用户给出可服务 model id
- 复检读数: 2027-01-01 21:37 用户恢复 group/group 后复算：`group/group` HTTP 200 · 2047ms · 18.1 tok/s · tools stop；`nvidia/qwen/qwen4-35b-a3b` HTTP 200 · 1055ms · 43.6 tok/s · tools stop（docs/review/model-baseline-20270101.md）
- 复检日期: 2027-01-01
- 状态: recovered

## BLK-08 · 上游大 agent 请求挂起（短探针 200 但 0-token keepalive）

- 阻塞类型: network
- 关联单号: H2（R146-C1）
- 证据（真实读数）: 2027-01-02 H2 会话 h2-a/h2-b/h2-d 在 `group/group` 连续 3 次 `UPSTREAM_EMPTY`（0 token，空转 4.7–5 分钟），h2-c 切 `doubao-work/doubao-2.2-turbo` 遇 403；03:23 单次短消息 7.13s HTTP 200 正常答复，但同刻单次 agent 形态探针（34.7KB system + 33 tools + 流式）90s 仅 17 个 `: keepalive`、0 正文 / 0 tool_calls；短 ping 不足以证明可派单
- 恢复条件: 上游路由组切换窗口结束后，以 agent 形态载荷（≥20KB system + ≥30 tools + 流式）单次探针复检；短消息 200 不作为派单依据
- 复检命令: node codelens-run/round133-driver.mjs --prompt=codelens-run/demand-h2-prompt.md --model=group/group --channel=native --base=http://127.0.0.1:8080 --log=codelens-run/h2-recheck.log --answer=codelens-run/h2-recheck-answer.md --summary=codelens-run/h2-recheck-summary.json
- 责任方: 上游（magpie 3425 路由组）/ 本人（派单前以 agent 形态复检）
- 最近恢复触发点: 2027-01-02 03:29 单次 agent 形态探针 5.15s 正常返回正文
- 复检读数: 2027-01-02 03:29 单次 agent 形态探针（40.9KB system + 33 tools + 流式 + include_usage）→ HTTP 200 · 5.15s · content 2 块 · `[DONE]` · prompt_tokens 11262 / completion_tokens 2；对照 03:23 34.7KB 载荷 90s 0-token
- 复检日期: 2027-01-02
- 状态: recovered
