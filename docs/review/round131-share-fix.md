# 轮 131 · 记录方分工（M2 snap4 遗留 P2 + 既有 backlog 2 条）

基线 `48c5ff3`（轮 130 终态）。本轮由**记录方**直接实现（用户裁决「分担它一部分任务」），不是 CodeLens 自主产出；CodeLens 侧不参与本轮改动，留待后续复核。

## 方向一 · 缺陷清单（4 条）

1. `server/src/services/mcp/mcp-path-discipline.ts` `resolveArg`：`--flag=<值>` 以「含分隔符即路径」启发式判定 → 非路径斜杠值被误改（实测 `--accept=text/html` → `C:\repo\server\text\html`、`--header=X-A/B` → `C:\repo\server\X-A\B`）。
2. `docs/review/_r122_dogfood.mjs`：`cwdIndependent` 只对「声明了 cwd 的 server」计算，真实配置无 cwd → 恒 `null`；且原先对**相对 cwd** 也按「与基 cwd 无关」判定，语义本身有误（相对 cwd 随 base 变化属设计）。
3. `server/tests/r130-dogfood-probe-guard.test.ts`：探针依赖 Node 类型剥离，失败时只报 `exit 1`，环境原因不可辨识。
4. `server/tests/probe-root-anchor.test.ts:159`：断言写死本机绝对路径 `C:/Users/Admin/Desktop/codelens-wt-a/...`（既有 backlog），换机器/目录即假红。

## 方向二 · 验证面/判据清单

- R131-C1：`mcp-arg-flags.test.ts` 新增用例固定「仅 `./` `../` `.\` `..\` 前缀归一；`--accept=text/html`、`--header=X-A/B`、`--path=sub/x`、`--date=2026/12/31` 原样保留」。
- R131-C2：探针新增合成样例：绝对 cwd 的 server 在 base/altBase 下结果一致；相对 cwd 的 server 按 `base/cwd` 解析。
- R131-C3：guard 测试遇到 `ERR_UNKNOWN_FILE_EXTENSION` 时抛出「需 Node ≥22.18 类型剥离」的环境前提错误。
- R131-C4：断言改由 `join(ROOT, 'docs', 'review', '_r127_full_before.json')` 计算。

## 变更单表

| 单号 | 类型 | 位置 | 现状 → 目标 | 判据 | 闸门 | 账本 |
|---|---|---|---|---|---|---|
| R131-C1 | 修复 | `mcp-path-discipline.ts` `resolveArg` | 「含分隔符即路径」→ 仅显式相对前缀（`./` `../` `.\` `..\`）归一 | `mcp-arg-flags.test.ts` 新用例 1 条 | `tsc --noEmit` + vitest | `value-check.json` R131-C1 |
| R131-C2 | 修复 | `docs/review/_r122_dogfood.mjs` | cwd 分支恒 null + 相对 cwd 误判 → 合成样例实打实走绝对/相对两条路径 | 探针自身 `violations` + `r122-dogfood-root` / guard 测试 | `node docs/review/_r122_dogfood.mjs` exit 0 | `value-check.json` R131-C2 |
| R131-C3 | 修复 | `r130-dogfood-probe-guard.test.ts` | 环境失败原因不可辨识 → 抛出 Node 类型剥离前提提示 | 同一 guard 测试（正常/破坏桩双绿） | vitest | `value-check.json` R131-C3 |
| R131-C4 | 修复 | `probe-root-anchor.test.ts:159` | 硬编码本机路径 → 由 `ROOT` 计算 | `probe-root-anchor.test.ts` 8/8 | vitest | `value-check.json` R131-C4 |

## 逐单 红 → 绿读数

- **R131-C1**：临时 `git stash` 仅回退 `mcp-path-discipline.ts`（即 48c5ff3 版），跑 `tests/mcp-arg-flags.test.ts` → **1 failed | 9 passed（10）**，失败用例正是 R131-C1 新用例；恢复实现后 → **10/10**。
- **R131-C2**：合成样例改为「绝对 cwd 才判与基无关 + 相对 cwd 按 base/cwd 解析」；中途实测到原断言把相对 cwd 误判漂移（`violations` 两条），修后探针 `violations: []`、`PASS 自用验用`。
- **R131-C3**：guard 测试改走 `runProbe()` 封装，正常实现 exit 0 + PASS、破坏桩 exit≠0 + FAIL 均保持绿。
- **R131-C4**：`probe-root-anchor.test.ts` 第 159 行断言换为 `ROOT` 计算后 8/8 绿（在 `cwd=server` 与仓库根两种调用下均成立）。

## 回归与闸门（记录方实测）

| 项 | 读数 |
|---|---|
| `npx tsc --noEmit -p tsconfig.json`（server） | exit 0 |
| 定向 vitest（7 文件：mcp-arg-flags / mcp-path-discipline / mcp-spawn-entry / r122-dogfood-root / r130-dogfood-probe-guard / r130-mutation-fixture-sync / probe-root-anchor） | **38 passed (38)** |
| `node docs/review/_r122_dogfood.mjs` | exit 0 · PASS |
| `node docs/review/_r128_mutation_probe.mjs` | 基线 GREEN · M1/M2/M3 全 KILLED（3/3） |
| `node scripts/check-value.mjs --root=wt-a` | PASS 6/6 |
| `node scripts/check-file-size.mjs --root=wt-a` | PASS（无越线） |
| `node scripts/check-change-forms.mjs --root=wt-a` | PASS 8/8 |
| 全量 `agent.verify(server, test)` | UNEXEC（本机 >600s 超时，按规程不跑） |

## 交付物

- 代码：`server/src/services/mcp/mcp-path-discipline.ts`、`docs/review/_r122_dogfood.mjs`
- 测试：`server/tests/mcp-arg-flags.test.ts`、`server/tests/r130-dogfood-probe-guard.test.ts`、`server/tests/probe-root-anchor.test.ts`
- 账本：`docs/review/value-check.json`（R131-C1..C4）、`docs/review/ledger-rounds.md` 轮 131 段

## 留给 CodeLens 的下一部分（未动）

- 全量 server 套件读数（拆 `test:unit` / `test:integration` 分跑，或夜间跑）以关闭 UNEXEC。
- `--root=` CLI 语义（旧调用者传 `server` 目录会 ENOENT）是否要兼容/告警。
- `_r122_dogfood.mjs` 的 `wiring` 仍是字符串包含检查（`wired.includes('resolveSpawnEntry(config, scrubEnv)')`），call-site 重构会误报。
- `_r128_mut.json`、`round124/126-dogfood.txt` 等探针副产物的去留。
