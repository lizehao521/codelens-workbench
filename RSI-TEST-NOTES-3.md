# RSI 测试备注 · 第 3 轮（RSI-TEST-NOTES-3）

> 对应审查日志 `RSI-REVIEW-LOG-3.md`。本文件只记录**可复现的测试路径**：测什么、怎么跑、预期看到什么。
> 所有「预期值」均来自本轮实跑；未跑的一律标 UNEXEC。
> 本轮**没有新增/修改测试文件**（`tests/` 归人所有），因此下面给的是「既有套件 + 手工探针」的组合验证法。

## 1. 三道必跑门（每次改 `server/src` 或 `client/src` 都要）

### 1.1 类型面（真 tsc，不用 type_check 工具代打）

- **目的**：编辑残留（TS1128/TS1005）与类型漂移的第一道网。第 2 轮记录过一次「工具报无错误、真 tsc 有错」，所以口径固定为命令行。
- **运行**：`cd server && node node_modules/typescript/bin/tsc --noEmit`；`cd client && node node_modules/typescript/bin/tsc --noEmit`
- **预期**：exit 0 + **stdout/stderr 皆空**。本轮实测：双端均 exit 0、空输出。
- **坑**：只看 exit code 不够，`--noEmit` 在有 diagnostic 时也可能 exit 0（取决于 tsconfig 的 `noEmitOnError`），所以要求「空输出」。

### 1.2 行数棘轮

- **目的**：保证「只许缩不许涨」，防止修一个 bug 顺手把文件吹大。
- **运行**：`cd server && node ../scripts/check-file-size.mjs`
- **预期**：`941 文件 / 941 达标 / 0 越线`、末行 `[PASS] 行数棘轮全部达标`。
- **本轮教训**：第 2 轮结束时这面是**红的**（`runtime.ts 537/531`、`http-request.tool.ts 347/341`、`ssrf-guard.ts 311/301`），却没人跑。修法只允许「压净值/拆文件」，**不许抬 ceiling**；例外必须 `attribution=human` 且在 `_raisedReason` 写明不可压的理由。
- **提示**：输出里会出现 `可出清单 … ssrf-guard.ts 已缩到 297 行（≤300），可从豁免里移除` —— 这是建议、不是自动执行；`scripts/` 归人所有，需人 promote。

### 1.3 eval 缺陷夹具

- **目的**：12 套件（slugify / chunk / parse_kv / interval_merge / parse_query / to_roman / inventory_rollup / job_queue / csv_import / json_patch / bank_ledger / rsi_report_parse）的参考实现必须全过 —— 这是「重构没有把判据改软」的地板。
- **运行**：`eval_run`（缺省全量）；单套件传 `suite=<id>`。
- **预期**：`passed 129 / total 129（100%）`，每个套件 `hiddenFailures: 0`。本轮实测一致。

## 2. 本轮改动对应的定向套件（谁改谁跑）

| 改动 | 跑哪个 | 本轮实测 |
|---|---|---|
| `middlewares/management-guard.ts`（`channelTokens`） | `test.run` `tests/management-guard.test.ts`（root=`server`） | 11/11 |
| `code-review/*`（争议并入 issues） | `tests/code-review/review.service.test.ts` + `tests/code-review/adversary.service.test.ts` | 5/5、5/5 |
| `utils/ssrf-guard.ts`（重定向透传 opts） | `tests/ssrf-guard.test.ts` | 11/11 |
| `tools/builtin/code-search.tool.ts`（二进制判定统一） | `tests/tools/code-search.smoke.test.ts` | 1/1 |
| `tools/builtin/http-request.tool.ts`（压注释回棘轮） | `tests/tools/http-request.smoke.test.ts` | 1/1 |
| `tools/builtin/test-run.tool.ts`（补测试备注 + 空 catch 归因） | `tests/tools/test-run.smoke.test.ts` | 1/1（本轮末跑） |

- **运行方式**：`test.run({ file: 'tests/<path>.test.ts', root: 'server' })`；等价命令行 `cd server && npx vitest run tests/<path>.test.ts`。
- **预期**：`failed: 0`。工具返回 `ok` 但 `failed>0` 时才是「跑完了但红了」，两者不要混。
- **未跑**：`npm run test:acceptance`（含 typecheck / vitest 全量 / krsi / 套件地板 / C1 / 工具契约）、`bash scripts/e2e.sh` → **UNEXEC**（体量与时窗；本轮以定向套件 + 双端 tsc + eval 129 + 棘轮交叉覆盖，不等价于全量）。

## 3. 三项自裁改动的验证法（含手工探针，因为 tests/ 不能动）

### 3.1 apply/verify 挂鉴权

- **目的**：证明「同机不变、跨机 fail-closed」，且**没有**把 Minis 链路弄断。
- **手工探针 A（同机、未配令牌）**：`curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:<PORT>/api/v1/rsi/verify -H 'content-type: application/json' -d '{}'`
  - **预期**：**不是 403**（loopback 放行，进入参数校验分支 → 400/422 一类）。
- **手工探针 B（配了令牌、不带令牌）**：`RSI_PUSH_TOKEN=test-token` 启动后重跑 A。
  - **预期**：**403** + `MANAGEMENT_FORBIDDEN`，体内含「管理接口需要有效令牌」。
- **手工探针 C（配了令牌、带对令牌）**：同 B，加 `-H 'Authorization: Bearer test-token'`。
  - **预期**：**403 不再出现**（回到 400/422 的参数错误）。
- **手工探针 D（错令牌）**：Bearer `test-toke`（少一个字符）→ **预期 403**（逐字比较，不做前缀/模糊匹配）。
- **注意**：探针 B/C 会改变「本机免密」语义（有意），测完把 `RSI_PUSH_TOKEN` 撤掉。

### 3.2 争议并入 issues

- **目的**：证明「主审查员零问题 + 对抗 n 条争议」不再对外表现为 `issues: []`。
- **手工探针（进程内，node REPL 或一次性脚本）**：构造 `ReviewService(repo, config, fakeAdversary)`，让 fake 返回 `report.issues: []` + `record.disputes: [{filePath:'a.ts', line: 3, challenger:'x', reason:'越权写盘', associatedItem:'安全模式：未校验路径'}]`，阈值取 `'建议'`。
- **预期**：
  - `report.issues.length === 1`；
  - 该条 `source === 'adversary'`、`severity === '重要'`、`dimension === '安全模式'`（由 `associatedItem` 命中）；
  - `dimensionCoverage['安全模式'] !== '通过'`；
  - `result.adversaryRecord.disputes.length === 1`（**原字段不变**，既有对拍不破）。
- **反证（顺序回归）**：同样的输入、阈值取 `'阻塞'` → `issues` **为空**。这是**预期**行为（人显式要求只看阻塞项），不是缺陷；如果哪天改成「先过滤再并入」，这条会反过来变空而 3.2 主探针仍绿 —— 所以两条要一起跑。
- **去重**：把同一条 dispute 在 `record.disputes` 里重复两次 → **预期** `issues.length === 1`。

### 3.3 `unreadable` 归因

- **目的**：证明「读不到」不再伪装成「太大」。
- **手工探针**：`shouldSkipFile('<sandbox>/nope.ts')`（不存在的路径）。
- **预期**：`{ skipped: true, reason: 'unreadable', size: 0, error: <ENOENT 消息> }`。
- **对照**：`shouldSkipFile('<sandbox>/big.ts', 1)`（上限设为 1 字节）→ `reason: 'size_exceeded'`，两者必须可区分。

### 3.4 `warningStore` 溢出淘汰

- **目的**：证明超上限时按溢出量裁掉最旧，而不是只 `shift()` 一条。
- **手工探针**：`useWarningStore.setState({ maxWarnings: 3, warnings: [] })` 后连调 5 次 `addWarning('m'+i)`。
- **预期**：`warnings.length === 3`、`warnings.map(w=>w.message)` 为最后三条（`m2,m3,m4`）。
- **对照**：`maxWarnings: 0` / `NaN` → 回落到常量 100，`warnings.length === 5`（不裁、不崩）。

## 4. 工具链自身的已知坑（本轮踩到/避开）

- `code_search` 工具在我这个沙箱里会把中文注释的 `.ts`、以及大量 `.md` 判为 `binary` 跳过（本机 `server/dist` 未随源码重建，跑的是旧判定），所以本轮**没用它做定位**，改用 `tmp/grep.mjs`（正则扫 + 显式列出 `files=…` 计数，可核对覆盖面）。
- **写文件的并行陷阱**：同一文件的两个 `replace` 若并发提交，后一次会基于旧快照落盘，**先前那次改动被静默丢弃**（本轮 `review.service.ts` 的 `inferDisputeDimension` 就这样丢过一次，靠 tsc 报 `TS2304` 抓回来）。规矩：**同一文件串行改，跨文件才并行**，改完必须真 tsc。
- `sys.exec` 两步确认会过期（5 分钟），批量命令用 `rsi_exec`（白名单 node/npm/npx/git/tsc/vitest，免审批，硬上限 60s）。

## 5. 一页速查

```
# 三道门
cd server && node node_modules/typescript/bin/tsc --noEmit        # 期望：空输出 exit 0
cd client && node node_modules/typescript/bin/tsc --noEmit        # 期望：空输出 exit 0
cd server && node ../scripts/check-file-size.mjs                  # 期望：941/941 达标 PASS
eval_run                                                          # 期望：129/129

# 定向（改哪跑哪）
test.run tests/management-guard.test.ts            root=server     # 11/11
test.run tests/code-review/review.service.test.ts  root=server     # 5/5
test.run tests/code-review/adversary.service.test.ts root=server   # 5/5
test.run tests/ssrf-guard.test.ts                  root=server     # 11/11
test.run tests/tools/code-search.smoke.test.ts     root=server     # 1/1
test.run tests/tools/http-request.smoke.test.ts    root=server     # 1/1

# 未跑（UNEXEC）
npm run test:acceptance        # server 全量
bash scripts/e2e.sh            # 端到端（Git Bash）
```