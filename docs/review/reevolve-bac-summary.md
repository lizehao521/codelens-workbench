# 重新进化主题 · B→A→C 串行收官记录（2027-01-01）

> 来源：「进化策略引擎」L3 全套进化（六维三档竞技场 🥇B > 🥈A > 🥉C；用户裁定「全要，B→A→C 串行」）。
> 执行：CodeLens 实例 8080（deepseek-v4.1-flash-free，native，reasoning_effort=high，REVIEW_TIMEOUT_MS=60000）；记录方负责守护、核验与接管收口。
> 纪律：串行 WIP=1、单不绿不开下一单、每阶段独立提交、**全程不 push**（主题落地单「不 push」仍有效）。

## 三阶段提交链

| 阶段 | 提交 / 产物 | 核心内容 | 核验读数 |
|---|---|---|---|
| **B** · 主题落地闭环自进化 | `SKILL.md` v1.7.0→v1.7.1；快照 `SKILL.md.v1.7.0.bak`、`gene-pool.md.20270101.bak`；仓库侧 `e67848b` | 新增必要否决项「目标预检 `target_preflight`」（靶区归属 / 路径可达 / 到期日已到）+「禁止范围自行收窄」；缺陷池 3 条闭合、pattern-002/014/023/026 实战回写；仓库版本 2.88.7→2.88.8 + 生成物/文档声明位 | 五道闸全过（change-forms 8/8、value 6/6、file-size 0 越线、code-shape 0 违规、version-ssot 六项 PASS），`check-manual-drift` PASS |
| **A** · 对外可见面收口 | `a454bce`（N-B1） | README 前 20 行改为一句话简介 + `npm install && npm start` + 四条边界（单用户/自托管/BYOK/不承诺团队版），前 20 行无内部黑话；版本声明仍 2.88.8 | 六道闸全过；1 文件 +19/−2；N-B2 见 UNEXEC |
| **C** · 到期日队列 + `expiry` 补闸 | `da34a4b`（7 文件 +371/−2） | `scripts/deferred-queue.mjs` + `scripts/lib/deferred-queue.mjs` 从 `defects.jsonl` 按 `computeLiability` 单一口径稳定派生只读 `docs/review/deferred-queue.md`；`check-doc-figures.mjs` 补 `changelog-untagged.json` 的 `expiry` 判定；新增两个判据文件 | 定向 16/16；`--check` 44 条 / 7 到期日 / 01-08..01-28 一致；`check-defects` D1–D10 全 PASS（`overdue: []`）；四闸全过 |

## 守护与接管记录

- **热授权**：B 阶段靶区在 8080 沙箱外（`allowDirs=[]`），记录方通过 `PUT /api/v1/sandbox-permissions` 仅放行 `~/.workbuddy/skills/进化策略引擎` 与 `~/.workbuddy/shared/evolution` 两目录（不重启、不放宽其它路径）。
- **A 阶段绕圈收口**：bac-b 会话 293 次调用滞留于 N-B2「从零演示」权衡；记录方停会话、发精简收口指令（bac-c，14 次调用）即完成 N-B1 提交与 N-B2 如实登记。
- **C 阶段熔断接管**：bac-d 会话 444 次调用后将核心产物全部落盘，因 `test.run` 连败熔断（`circuit_open`）中止；记录方修复 `renderQueue` 只剩 `deferred`（`open` 属当日显式负债不入延期队列，真实台账 open=0 故队列读数不变），复跑全绿后提交 `da34a4b`。
- **全程 0 上游空响应错误**；未改松既有断言、未抬 `scripts/file-size-baseline.json` ceiling、未改 D5/D10 判据强度。

## UNEXEC 与未决（如实登记）

- **N-C1 / N-C2 / N-C3**：`进化策略引擎/`、`gene-pool/pattern-005.md`、`pattern-006.md`、`tools/check_engine.py` 不在本工作根 → UNEXEC（未拿邻近目录顶替）；N-C4 引擎侧 `audits/baseline.jsonl` 3 条 deferred 同理。
- **N-B2**：v2.88.7 Release 资产下载 200 已实测；v2.88.8 Release 404（不 push 无法创建）、「按 README 命令从零跑通演示」受沙箱 60s/命令白名单/不得动 8080 限制 → UNEXEC，未伪造读数或截图。
- **N-C4 到期当日复核**：最早到期日 2027-01-08，今天无到期项（`overdue: []`），不预填记录；到期日机械兜底已存在（D5 报 `expired`）。
- **外部价值读数**：按主题落地单纪律，N-B1/B2 只修通分发路径，外部价值仍记 UNEXEC，直到真的有人下载/提问。
- **push**：本链未推送，等待用户发话；`main` 本地领先 `origin/main` 4 笔（`e67848b`、`a454bce`、`da34a4b` + 本记录提交）。
