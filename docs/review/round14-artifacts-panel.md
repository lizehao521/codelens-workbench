# 轮 14 记录（2026-12-22 · 再续五轮 · 第 5/5 轮 · 完整闭环）

> 指令：「再续上五轮完整的」。轮 14 为五轮之 5（收尾）。
> 模式：混合（诊断 → 修复 / 增强 / 精炼）。未新增外部能力，未改公共契约形态（只登记错码 + 注释口径）。
> 靶区（自主确定）：**制品（artifacts）面板** —— `server/src/services/artifacts/artifact.service.ts`（路径 jail + 有界读 + 大小上限）、
> `server/src/controllers/artifacts.controller.ts`（`/api/v1/sessions/:sessionId/artifacts` HTTP 面）、
> `server/src/routes/artifacts.routes.ts`（接线）、`server/src/utils/errors.ts`（制品错码登记）。
> 选靶依据：轮 1-13 的靶区（rsi / judge / 审批链 / agent / post-sync-verify / scripts / proactive / utils / governance / memory）
> 均未触及制品面板面；全量扫描 `ArtifactService`/`ArtifactsController`/`artifacts` 在 `tests/` **0 条直接判据**（仅 `executor`/`output-governance`
> 间接覆盖 `.artifacts/` 落盘写路径）；旧 RSI 审查（2026-12-10，`docs/history/root-reports/RSI-REVIEW-LOG-14.md`）自认两点未闭合：
> ① 唯一验证是临时探针 `tmp/rsi-probe13.ts`（已不在仓）并建议「后续固化为正式用例」——从未落成；
> ② 「artifact controller 的 400/404/413 映射未做端到端验证」。

---

## 阶段一 · 双清单（双循环互审）

### 方向一：以代码逻辑审代码质量（空转 / 假绿）

| 编号 | 严重度 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R14-Q1 | 高 | `artifact.service.ts`（168 行）+ `artifacts.controller.ts`（80 行）+ `artifacts.routes.ts` | 制品面板整块在 `tests/` **0 条直接判据**：`ArtifactService` / `ArtifactsController` 在 `tests/` 0 引用；唯一验证是已删除的 `tmp/rsi-probe13.ts` 与旧审查文案。路径越界 / 大小上限 / 归属 / 错误映射任一被改坏，444 文件全量回归照绿 | 安全不变量（path jail / 20MB 上限）与 HTTP 归属面长期裸奔，旧审查自认「建议固化」未落 | 新增 `tests/artifacts-panel.test.ts` + `artifacts-panel-http.test.ts`（C3），对不变量逐条钉红→修 |
| R14-Q2 | 中 | `artifacts.controller.ts:35-80` | 三个错码 `ARTIFACT_NOT_FOUND` / `ARTIFACT_PATH_ESCAPE` / `ARTIFACT_TOO_LARGE` 未登记 `ErrorCode` / `STATUS_BY_CODE`：`isKnownErrorCode(...) === false`、`new AppError('ARTIFACT_NOT_FOUND','x').status === 500`（探针实测）；当前只因每处手写第 3 参 status 才凑对 | 少写 status 就静默降级 500；`knownCode` 这条「错码暴露」契约对制品面失效 | C2：登记三码 404/400/413 + controller 改用 `ErrorCode.*` |
| R14-Q3 | 中 | `artifacts.controller.ts:8-9` 文件头 | 头注写「历史空哈希会话放行」，与 D22 后的 `assertSessionOwned`（空哈希 → 403 需恢复码认领）相反；同文件 `assertOwned` 注释又写「空哈希需恢复码认领」——同文件两套口径 | 读者按头注期待「放行」，易改回匿名放行 / 写错测试基线 | C4：修头注 + C3 用 403 回归锁钉住实际行为 |
| R14-Q4 | 低 | `artifact.service.ts` 三处 catch | `ArtifactNotFoundError` 不带 `cause`（旧审查 P3 遗留原文）：ENOENT/EACCES/EISDIR 全被改写为统一文案，排障看不到底层原因 | 排障只见统一文案 | C5：`super(message, { cause })` |

### 方向二：以代码质量审代码逻辑（裸奔）

| 编号 | 严重度 | 位置 | 现象（实跑探针） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R14-L1 | 中 | `artifact.service.ts:153-171` `resolveWithinSandbox` | **沙箱根以分隔符结尾时全部路径误判越界**：`root='C:\'`（或 POSIX `/`）→ `root + path.sep` 得 `C:\\`（`//`）→ 任何路径都 `startsWith` 失败 → `ArtifactPathEscapeError`。探针：sandboxRoot=盘符根、真实文件在 `.artifacts/` 内 → 修前抛逃逸（red 1 failed），修后读出正文 | SANDBOX_ROOT 配成盘符根 / 容器 `/` 的部署，制品面板整块不可用且报「逃逸」误导 | C1：`withinRoot()`——根已带分隔符则不重复拼 |
| R14-L2 | 中 | `artifacts.controller.ts:67-72` + `utils/errors.ts` | 三枚制品错码未登记：`isKnownErrorCode=false`，`new AppError(...)` 不给显式 status 即 500（探针 red 1 failed） | 同 Q2 两面：判据缺位 ↔ 错码裸奔 | C2 |
| R14-L3 | 低 | `artifact.service.ts` 错误路径 | 缺失 / 不可读的底层 errno 被吞：探针 `cause === undefined`；修后 `cause.code === 'ENOENT'` | 同 Q4 两面 | C5 |
| R14-L4 | 低（登记未改） | `artifact.service.ts:116-143` | `open(abs,'r')` 先于 `isFile()` 判定：若 `artifact_path` 指向 FIFO / 设备文件，POSIX 下 `open` 可阻塞（沙箱内 Agent 可 `mkfifo`），端点无超时等待写端 | 低概率 DoS（当前客户端不调用该端点；需 POSIX 环境验证） | 未修，登记剩余风险（改法：open 前 `stat` 拒非普通文件） |
| R14-L5 | 低（登记未改） | `artifact.service.ts:157-166` | `realpath` 与 `open` 之间 TOCTOU（换符号链接）；理论竞态，`.artifacts` 对 Agent 可写 | 理论竞态，需与 fs 工具写权限联动才可利用 | 未修，登记 |

### 咬合对账

- Q1 ↔ L1 / L2 / L3：制品面板 0 判据让三处逻辑长期可逃；C3 的判据先把 L1（1 failed）、L2（1 failed）钉红，再 C1 / C2 修转绿；L3 以临时还原 pre-cause 版本单独钉红（1 failed）→ C5 修转绿。
- Q2 ↔ L2：同一缺陷两面（错码在 controller 手写 ↔ ErrorCode 未登记）；C2 一步闭合。
- Q3 ↔ C3 空哈希 403 用例：头注口径（放行）与实际（403）分叉 → C4 修注释、C3 锁行为。
- Q4 ↔ L3：同一缺陷两面（错误丢 cause）。
- Q1 ↔ Q2 均已由 C3 的「错码登记」用例钉死（`knownCode=true` 与 `statusForCode` 可判）。

---

## 阶段二 · 变更单（5 张全绿）

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 红 → 绿验证 | 状态 |
|---|---|---|---|---|---|---|
| R14-C1 | 修复 | 裸奔 L1 | `services/artifacts/artifact.service.ts` | `root + path.sep` 拼前缀 → 新增 `withinRoot(root,target)`：根已以分隔符结尾不再拼；词法与 realpath 两处共用 | 红 1 failed（`ArtifactPathEscapeError` 误判）→ 绿 | 验收绿 |
| R14-C2 | 增强 | 空转 Q2 / 裸奔 L2 | `utils/errors.ts` + `controllers/artifacts.controller.ts` | 三错码未登记 → `ErrorCode` 增 `ARTIFACT_NOT_FOUND/PATH_ESCAPE/TOO_LARGE`，`STATUS_BY_CODE` 404/400/413；controller 改用 `ErrorCode.*`（去掉手写 status） | 红 1 failed（`isKnownErrorCode` false / status 500）→ 绿 | 验收绿 |
| R14-C3 | 增强 | 空转 Q1 / Q2 | `tests/artifacts-panel.test.ts`（新，212 行，10 用例）+ `tests/artifacts-panel-http.test.ts`（新，196 行，7 用例） | 0 判据 → 17 条：service list/get/空文件/缺失/目录/跨会话/词法越界/绝对路径/symlink/超限/根边界/cause；控制器归属 403/400/404、映射 400/404/413、错码登记、HTTP 路由 200/403/400/404 | 首跑 3 failed｜14 passed（1 条为测试自身字节数笔误，已在 C3 内更正；2 条为 L1/L2 真红）→ 修后 17/17 绿 | 验收绿 |
| R14-C4 | 精炼 | 空转 Q3 | `controllers/artifacts.controller.ts:8-10` | 头注「历史空哈希会话放行」→「历史空哈希（未认领）会话同样 403，需先走恢复码认领」；零行为变化（C3 空哈希 403 用例锁住实际行为） | tsc 0 + 17/17 绿 + 全量 446/3689 绿 | 验收绿 |
| R14-C5 | 增强 | 空转 Q4 / 裸奔 L3 | `services/artifacts/artifact.service.ts` | `ArtifactNotFoundError` 加 `options?: { cause?: unknown }`；三处 catch 透传原始 err | 临时还原 pre-cause 版本：1 failed（cause `undefined`）→ 实现后绿 | 验收绿 |

- 说明：首版判据文件 519 行触棘轮（新文件 ≤300 行），已按「service+安全」/「HTTP 面」拆成两份（212 / 196 行），棘轮 1172/1172 达标。
- 临时文件清理：`server/scripts/_scan14.mjs`、`server/scripts/_tmp14_artifact.service.ts`、`server/scripts/_fulltest14.json` 已删；`_tmp*`/`_scan*` 现状 0。

---

## 阶段三 · 测试备注

- 目的：钉住制品面板四类不变量——① service 读取语义（list 过滤/升序/字段、get 正文与字节数、跨会话不可读、空文件/缺失/目录）；② 安全不变量（词法越界、绝对路径、symlink 逃逸、20MB 上限、沙箱根分隔符边界）；③ 控制器归属与错误映射（403/404/400/413、空哈希 403、错码登记）；④ 路由接线（异步 detail 的 rejection 经统一错误壳）。
- 运行方式：`cd server && node node_modules/vitest/vitest.mjs run tests/artifacts-panel.test.ts tests/artifacts-panel-http.test.ts`
- 预期结果：2 文件 / 17 用例全绿（`-t cause` 单跑 1 用例：红基线 `cause===undefined`；修后绿）。
- 环境：`os.tmpdir()` 下 `mkdtemp` 沙箱；符号链接用例在宿主不允许建链时自动跳过（本机实际执行）；20MB 上限用 `truncate` 造稀疏文件（不占磁盘、不进内存）。

---

## 守护门禁（独立复验 · 实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（server） | 0 错 | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run`（server，全量） | **446 文件 / 3689 用例全绿**（基线 444/3672；+2 文件 +17 用例，failedFiles=0，success=true） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | 83=83，独立读取键=1 OK | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | 1172 文件 / 1172 达标 / 0 越线（存量豁免 93 件） | 0 |
| D4 漂移 | `.self-upgrade/baseline.json`（624 protected） | 本轮改动 3 个 src 文件（artifact.service.ts / artifacts.controller.ts / utils/errors.ts）+ 2 个新 tests 文件均**不在** protected 清单（grep `artifact` / `errors.ts` 0 命中）→ 0 新增哈希漂移；新 tests 文件待人工重锚 | — |

---

## 阶段四 · 验收对账表

| 编号 | 所属轮次 | 类型 | 来源 | 处理 | 验收状态 |
|---|---|---|---|---|---|
| R14-C1 | 14 | 修复 | 裸奔 L1 | `withinRoot` 根分隔符边界修复 | 验收绿 |
| R14-C2 | 14 | 增强 | 空转 Q2 / 裸奔 L2 | 三枚制品错码登记 ErrorCode + controller 引用 `ErrorCode.*` | 验收绿 |
| R14-C3 | 14 | 增强 | 空转 Q1 / Q2 | 2 份新判据 17 用例（service/安全 + HTTP 面） | 验收绿 |
| R14-C4 | 14 | 精炼 | 空转 Q3 | artifacts.controller 头注口径（D22） | 验收绿 |
| R14-C5 | 14 | 增强 | 空转 Q4 / 裸奔 L3 | `ArtifactNotFoundError` 保留 cause | 验收绿 |

---

## 收口与剩余风险

- 最高价值产出：制品面板首次进入互审并补上 0→17 条判据，实测并修掉 3 处真实问题——
  ① `resolveWithinSandbox` 在沙箱根以分隔符结尾（`C:\` / `/`）时把所有路径误判「逃逸」（整块面板不可用且误导）；
  ② 三枚制品错码未登记 `ErrorCode`（`knownCode=false`，少写 status 即 500）；
  ③ `ArtifactNotFoundError` 丢底层 `cause`（旧审查 P3 遗留）。
  另修正 controller 头注与 D22 相反的空哈希口径。全量 446/3689、typecheck、env 闸、arch-drift、棘轮 1172/1172 全绿，D4 零新增漂移。
- 剩余风险：
  1. D4（人工）：5 条既有漂移未重锚（轮 1-8 既有），本轮 0 新增；新增 2 份 `tests/` 判据文件需人工 `--baseline` 纳入。
  2. **L4（FIFO/设备文件阻塞）**：`open(abs,'r')` 先于 `isFile()` 判定，POSIX 下 FIFO 可让请求阻塞；当前客户端未调用该端点，默认风险低。改法：open 前 `stat` 拒非普通文件（另立单，需 POSIX 环境验证）。
  3. **L5（realpath→open TOCTOU）**：`.artifacts` 对 Agent 可写，理论上可 swap 符号链接；与 fs 工具写权限联动才可利用，未修。
  4. `ArtifactService.list` 无分页/上限（会话 artifact 多时响应大）；加 limit 是契约变更，未动，登记。
  5. `get` 对二进制/非 UTF-8 文件仍按 UTF-8 解码（接口注释「二进制不在本接口返回正文」与实现不完全一致）；制品文件由 executor 写成 JSON，实际影响低。
  6. 20MB 上限的**精确边界**（等于 MAX 应允许）未单独用例，仅覆盖 MAX+1 必拒。
  7. `artifacts` 三个错码登记后，`knownCode=true`；行为不变（仍是 404/400/413）。
  8. EOL：本轮改动文件为 CRLF（与仓库主基调一致），未做归一化；D4 未发生哈希漂移。
  9. 日志落盘：`RSI-REVIEW-LOG-NEW.md` 不在写范围 → 本轮记录在本文件（`docs/review/round14-artifacts-panel.md`）。
