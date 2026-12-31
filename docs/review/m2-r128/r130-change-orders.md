# M2 复审开放项 → 下一轮（轮 130）变更单草稿

> 来源：`docs/review/m2-r128/round128-m2-review-snap1.md`（snap1/snap2 终态核对，基线 `aee408a`）。
> 只登记，未派单、未改代码。裁决权在人（是否派单 / 是否豁免）。

## 拟立变更单（P1，建议本轮清）

| 拟编号 | 级别 | 位置 | 问题（一句话） | 建议验收判据（先红后绿） |
|---|---|---|---|---|
| R130-C1 | P1 | `docs/review/_r128_mutation_probe.mjs:82` | M3 破坏夹具 `find` 串仍是旧 ROOT 行，与 `aee408a` 后 `_r122_dogfood.mjs:17` 失配 → M3 记 `FIXTURE-ERROR`，破坏夹具 3/3 退化 | 同步 M3 find 串后重跑 `_r128_mutation_probe.mjs` → 3/3 KILLED（无 FIXTURE-ERROR） |
| R130-C2 | P1 | `docs/review/_r122_dogfood.mjs:40,44-46,54-63` | 探针复制 `isResolvableArg` 自行复算（真实实现回退仍 PASS=假绿）；`allExist` 对 flag/URL 也 `existsSync`（配置一加 `--stdio` 探针恒 FAIL）；`cwdIndependent` 死分支且不进 `ok` | 探针改为调用/加载真实模块（或至少对 `isResolvableArg` 做行为契约断言）；`exists` 只判路径项；删或真验 cwd 无关；加「TS 回退到 path.resolve(cwd,arg) 时探针必红」的夹具证据 |
| R130-C3 | P1 | `server/src/services/mcp/mcp-path-discipline.ts:20-23` | 只认 `scheme://`：`node:fs`/`mailto:`/`data:`/`urn:` 仍被拼成 `<cwd>/...`，与 env 侧 `isPathLike` 口径不一致 | 明确 URI scheme 边界并**单点定义**（args 与 env 共用判定），补 `node:fs`/`mailto:`/`file://` 用例 |
| R130-C4 | P1 | 同文件 `:36,:46` + `server/tests/mcp-arg-flags.test.ts` | `--path=./x` 等 `--flag=<相对路径>` 被整体豁免（不解析不告警），注释仍写旧口径；用例仅 3 条，边界未钉 | 明确契约（解析/豁免二选一并写注释）；补空串、`-`、`--`、`./rel`、`../x`、`file://`、`--path=./x`、显式 `cwd` 下 flag 保留的用例 |

## 拟记 backlog（P2，不阻塞）

| 编号 | 位置 | 问题 |
|---|---|---|
| R130-B1 | `server/tests/probe-root-anchor.test.ts:159` | 硬编码本机绝对路径 `C:/Users/Admin/Desktop/codelens-wt-a/...`（换机器必红；A 自报 backlog） |
| R130-B2 | `docs/review/_r122_dogfood.mjs:17` | `--root=` 语义改仓库根属破坏性 CLI 变更（旧调用 `--root=<repo>/server` 会 ENOENT）→ 记录/注释需明示，仓内 grep 无旧调用 |
| R130-B3 | 全量 `npm test` | 本机 600s 内跑不完 → 需拆 `test:unit` / `test:integration` 或加长通道，否则每轮只能 UNEXEC |
| R130-B4 | `wt-a/codelens-run/`、`.self-upgrade/service-audit.jsonl` | 未跟踪副产物来源未归属 → 确认是否测试副作用、纳入忽略 |
| R130-B5 | `round124-dogfood.txt` / `round126-dogfood.txt` | `M` 为 EOL/stat 噪声（blob 与 HEAD 相同），非探针刷新，别算改动 |
