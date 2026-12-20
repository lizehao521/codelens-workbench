# RSI 测试备注 · 第 2 轮（RSI-TEST-NOTES-2）

> 对应审查日志 `RSI-REVIEW-LOG-2.md`（阶段 0-5 + 汇总）。本文件只记录**可复现的测试路径**：测什么、怎么跑、预期看到什么。
> 所有「预期值」来自本轮实跑输出，未跑的一律标 UNEXEC。

## 1. 类型面（每次改 src/ 必跑）

- **目的**：确认编辑没有引入类型错误/语法残尾（本轮曾出现编辑残留导致 TS1128/TS1005，而 `type.check` 工具当时误报「无错误」，故改用真 tsc）。
- **运行**：`cd server && node node_modules/typescript/bin/tsc --noEmit`
- **预期**：`exit 0`，stdout/stderr 均为空。本轮实跑：exit 0，耗时约 12s。
- **注意**：不要用 `npx`（本环境白名单只有 `git`/`node`）；需要 tsx 时用 `node --import tsx <script>`。

## 2. 二进制判定探针（修复 sandbox-walk 误判）

- **目的**：证明 `isBinaryFile` 不再把「中文注释源码」判成二进制，同时仍能识别真正的二进制；并证明只读头部样本（不再整文件读取）。
- **脚本**：`.artifacts/probe-binary.mts`（临时探针，不入库）
- **运行**：`cd server && node --import tsx ../.artifacts/probe-binary.mts`
- **预期 4/4 PASS**（本轮实跑输出）：
  - `中文注释 TS 源码 → 文本(false)` —— 用 `server/tests/api-error-shape.test.ts`（修复前被判 binary 跳过）
  - `含 NUL → 二进制(true)`
  - `非法 UTF-8 高位字节流 → 二进制(true)`（0x80–0x8f 连续字节）
  - `空文件 → 文本(false)`
- **修复前基线**：同一探针首跑即 `FAIL ... actual=true`（源码被判二进制），修复后 ALL PASS。
- **端到端复核（需重启服务，UNEXEC）**：`code_search` 的 `skipped` 应从 202 降到接近 0。注意工具跑的是 `server/dist`，须先 `npm run build` 再重启 `node --max-old-space-size=3072 dist/app.js`，否则看到的是旧行为。

## 3. 进程树终止探针（修复 process-tree POSIX 早返回）

- **目的**：验证契约「`killProcessTree(pid)` 返回的那一刻，`process.kill(pid,0)` 必须已得 ESRCH」。
- **脚本**：`.artifacts/probe-kill.mts`
- **运行**：`cd server && node --import tsx ../.artifacts/probe-kill.mts`
- **预期**：`alive_before=true alive_after_return=false` → `PASS 返回即已终止（ESRCH）`。本轮实跑 PASS。
- **覆盖缺口（诚实标注）**：本机是 Windows，只覆盖 `taskkill /T /F` 分支；**POSIX 分支（`kill(-pid)` + 新增的 `waitForDeath`）无法在此实跑**，仅类型/静态验证。在 Linux 上复跑同一探针即为该分支的验收方式。

## 4. 既有 smoke 套件（改工具代码后的最小回归）

- **运行**：`test.run` 指定单文件（或用 `cd server && npx vitest run tests/tools/<name>`；npx 需白名单放行）
- **本轮实跑**：
  - `tests/tools/code-search.smoke.test.ts` → **1/1 passed**
  - `tests/tools/http-request.smoke.test.ts` → **1/1 passed**
- **预期**：两文件全绿，无 failed。

## 5. 未跑项（UNEXEC，不算通过）

- `cd server && npm run test:acceptance`（含 typecheck / test:ci / suite-floor / tool-contract / file-size / runtime-view）——**未跑**，预期全绿，但本轮无证据。
- `cd server && npm test` / `npm run test:ci` 全量 vitest——**未跑**。
- `cd client && npm test`、`bash scripts/e2e.sh`——**未跑**。

## 6. 调用口径备注（沿用阶段 2 结论）

- `code_review`（对抗模式）判定通过的条件：`issues` 为空 **且** `adversaryRecord.converged === true`；但**必须同时人工读 `disputes`**——本轮实测存在 `issues:[]` + `disputes:5` 且 `degraded:false` 的情形（真实争议被丢弃，已在汇总中列为 P1 待决策）。
- `code_review` 依赖上游凭据；若返回 `503 APIG.0602 临时凭据已过期`，属于上游凭据问题，不是本地配置错误，等恢复后重试。
- `server/.env` 必须同时保留 `LLM_SERVER_API_KEY`（`config/env.ts` 的 key 池来源）；只留 `DEEP_ASSESSOR_API_KEY` 会让 `code.review` 报 503。