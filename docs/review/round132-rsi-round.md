# 轮 132 · R132-C1..C4（CodeLens A 实例四单，记录方收尾校正）

基线 `0849d21`（轮 131 终态）。任务单原样派给 A 实例（会话 `e79abe60` → `9c889516`，模型 `qwen/qwen4-35b-a3b`）。A 实例在 C2/C3/C4 做出主体，但中途误改判据（`docs/review/_r127_scan.mjs`）且卡在 `probe-root-anchor.test.ts` ⑦；记录方于 18:59 终止该轮并按用户授权接手收尾：撤销判据改动、修正破坏桩、压缩行数、完成 C1 拆片、写账本与提交。

## 变更单表

| 单号 | 类型 | 位置 | 现状 → 目标 | 判据 | 闸门 |
|---|---|---|---|---|---|
| R132-C1 | 修复（读数） | `codelens-run/c1-json/shard-*.json` | 全量 server 套件 UNEXEC → 12 片实跑并合计 | 625 文件 / 4678 用例 / 4648 passed / 27 failed / 3 skipped | vitest shard |
| R132-C2 | 修复 | `scripts/lib/gate-root.mjs`、`check-value.mjs`、`check-change-forms.mjs`、`check-file-size.mjs` | `--root=` 三套各写各的 → `resolveGateRoot` 单点（`<repo>/server` 自动纠正 + stderr 告警，不存在目录拒绝并退出） | `tests/r132-gate-root-cli.test.ts` 3 例 | vitest |
| R132-C3 | 修复 | `docs/review/_r122_dogfood.mjs`、`mcp-path-discipline.ts`、`_r132_broken_wiring.mjs` | 接线用源码子串 `wired.includes(...)` + 探针自带 `URI_SCHEME_RE` 拷贝 → 调真实 `resolveSpawnEntry` 做行为断言、`classifyMcpArg` 单点分类 | 探针 PASS；两破坏桩 exit 1；`tests/r132-dogfood-wiring.test.ts` | vitest + 探针 |
| R132-C4 | 修复 | `docs/review/_r128_mutation_probe.mjs`、两份 dogfood.txt、`_r128_mut.json` | 变异探针 JSON 落在 `docs/review/_r128_mut.json` 且不清理 → 写 `os.tmpdir()` mkdtemp + 结束删；仓库 EOL 噪声与副产物清出 | 探针 3/3 KILLED；`_r128_mut.json` 不存在 | 探针 |

## 逐单 红 → 绿读数

- **R132-C2**：`r132-gate-root-cli.test.ts` 扩成「三闸 `--root=<repo>/server` 都告警、正常根不告警」；`check-change-forms.mjs` 因新增 import 涨到 304 行顶爆 `check-file-size`，把 warning/rejected 处理抽成 `gateRootOrExit`（`gate-root.mjs`），回到 **298 行**；`r132-gate-root-cli` + `r132-dogfood-wiring` + `r130-dogfood-probe-guard` + `mcp-arg-flags` 共 **21/21**。实测：`check-value --root=<wt-a>/server` 告警 + PASS 6/6；`--root=<不存在>` → `check-value` rc=1 / `check-file-size` rc=2 / `check-change-forms` rc=1。
- **R132-C3**：探针不再读 `mcp-manager.service.ts` 源码找子串；改为 `resolveSpawnEntry({command,args,env,cwd}, scrubEnv, parentEnv, base)` 的返回值断言（rel/x.cjs → 绝对、`--stdio` 保留、`KB_FILE` 归一、`FLAG` 原样、`PATH=scrubbed`、`SECRET` 不泄漏）+ 合成样例锁 `node:fs` / `mailto:` / `--flag=./x` / `--accept=text/html`。`resolveArg` 改为真正调用 `classifyMcpArg`。
- **R132-C4**：还原 `docs/review/round124-dogfood.txt`、`round126-dogfood.txt` 的换行噪声；`_r128_mut.json` 删除；变异探针运行后 `git status` 不再出现 `_r128_mut.json`。
- **R132-C1**：`vitest run --shard=i/12`（顺序 12 片，19:07:35 → 19:24:08）：

| 片 | 文件 | 用例 | 通过 | 失败 | 跳过 | 耗时 |
|---|---|---|---|---|---|---|
| 1 | 53 | 443 | 442 | 0 | 1 | 83s |
| 2 | 52 | 313 | 313 | 0 | 0 | 92s |
| 3 | 52 | 285 | 284 | 1 | 0 | 51s |
| 4 | 52 | 429 | 429 | 0 | 0 | 87s |
| 5 | 52 | 388 | 384 | 2 | 2 | 92s |
| 6 | 52 | 413 | 413 | 0 | 0 | 73s |
| 7 | 52 | 388 | 384 | 4 | 0 | 52s |
| 8 | 52 | 364 | 361 | 3 | 0 | 76s |
| 9 | 52 | 395 | 393 | 2 | 0 | 86s |
| 10 | 52 | 451 | 448 | 3 | 0 | 79s |
| 11 | 52 | 423 | 411 | 12 | 0 | 56s |
| 12 | 52 | 386 | 386 | 0 | 0 | 162s |
| **合计** | **625** | **4678** | **4648** | **27** | **3** | **989s** |

失败归因（不是猜测，做了对照）：
1. **基线既存 10 条 / 6 文件**：`merged-entry` 2、`persona-codelens` 1、`version-ssot-check` 3、`playbook-injection` 1、`check-defects` 1、`check-doc-refs` 2。在基线 worktree（`codelens-wt-base` @ `0849d21`，node_modules 联接）定向复跑同样 15 个文件，结果与 wt-a **完全一致**（21 文件 / 122 用例 / 112 passed / 10 failed，失败的正是这 6 个文件）。性质：Windows `core.autocrlf=true` 下 `PERSONA-CODELENS-V1.md` 由 6024B → 6134B（110 处 LF→CRLF）；v4.1 手册与测试期望指纹/字节数不一致；check-defects 条数期望（44）与账本现状（92）不一致；merged-entry 的 `/evo` 502 与 CSP 断言。
2. **环境态 17 条 / 9 文件**（6 个断言级：`test-run` 10、`fs-list-recursive-depth` 3、`agent-loop-e2e` 1、`closure-drill` 1、`write-occupancy` 1、`glob-doublestar` 1；另有 3 个文件 `bridge-selftest` / `fs-replace-empty-oldtext` / `fs-read-default-doc` 仅 afterAll hook 报错、用例 0 失败）：错误全是 `SAFE_DELETE_BULK_CONFIRM_REQUIRED {count:50,threshold:50,scope:"turn"}`。同一批文件在 wt-a **定向**复跑（21 文件 / 122 用例）已不再出现 → 是全量同进程跑时删除计数跨文件累到阈值 50 的汇总噪声，与本次改动无关（基线定向同样不出现）。
3. **回归 = 0**：R132 改动的 8 个文件 + 3 个新文件涉及的判据全部通过；上述 27 条中无一条指向本轮 diff。

## 记录方接手时纠正的一处判据改动

A 实例为让 `probe-root-anchor.test.ts` ⑦（`process.cwd()` 且无 `import.meta.url`：1 处）变绿，修改了 `docs/review/_r127_scan.mjs` 的扫描规则（逐圈排除注释、字符串、`// M1/M2/M3`），属**改判据**。记录方 `git checkout` 还原该文件，改为清理违规点本身：`docs/review/_r132_broken_wiring.mjs` 去掉 `process.cwd()`（改由 `resolveSpawnEntry` 第 4 参传 baseCwd）。扫描结果恢复为 0，测试 8/8。

## 回归读数（记录方实跑）

| 项 | 读数 |
|---|---|
| `tsc --noEmit`（server） | exit 0 |
| 定向 vitest 8 文件（probe-root-anchor / r132-gate-root-cli / r132-dogfood-wiring / r130-dogfood-probe-guard / mcp-arg-flags / r130-mutation-fixture-sync / r131-arg-flags-relative / check-change-forms-f57 + check-change-forms） | **51 passed (51)** |
| `node scripts/check-value.mjs` | PASS 6/6 |
| `node scripts/check-file-size.mjs` | PASS（无越线） |
| `node scripts/check-change-forms.mjs` | PASS 8/8 |
| `node docs/review/_r122_dogfood.mjs` | exit 0 · PASS |
| `CODELENS_MCP_RESOLVER=_r130_broken_resolver.mjs` / `_r132_broken_wiring.mjs` | exit 1 / exit 1 |
| `node docs/review/_r128_mutation_probe.mjs` | 基线 GREEN；M1/M2/M3 **3/3 KILLED**；无 `_r128_mut.json` |
| 全量 server 套件 | 625 文件 / 4678 用例 / 27 failed（10 既存 + 17 环境态，0 回归） |

## 仍开放（留给下一轮）

- 基线既存 10 条：`persona-codelens`（CRLF 字节断言）、`check-doc-refs` D0 / `playbook-injection`（手册指纹漂移）、`version-ssot-check`（`REFUSE_ROUNDTRIP`）、`check-defects`（条数期望过期）、`merged-entry`（`/evo` 502 + CSP）—— 都是判据/数据面与当前仓库状态不同步，不属 R132 范围。
- 全量单进程跑的 safe-delete 汇总计数（threshold 50）会被跨文件删除累计顶到，需在测试夹具层做隔离或按文件重置计数。
- 记录方在 A 实例上重建的 `codelens-run/r132b-*` 日志与 `c1-json/*.json` 属工作区产物，不入库。
