# 轮 130 · 承接 M2 复审：修 4 条 P1（R130-C1..C4）

基线 commit `9259c4f`（前序 `aee408a`）。本轮只做 4 张修复单，不动轮 129 账本收尾。

## 方向一 · 缺陷/失配清单

1. `docs/review/_r128_mutation_probe.mjs:82` M3 的 find 串仍是旧 ROOT 写法 → 报 FIXTURE-ERROR，破坏夹具 3/3 退化为 2/3。
2. `docs/review/_r122_dogfood.mjs` 手工复制 `isResolvableArg` 自行复算 + 只查源码里两个符号字符串 → 实现回退也仍 PASS（假绿）。
3. 同脚本 `exists` 对保留的 flag/URL 也调 `fs.existsSync` → 配置一加 `--stdio` 就恒 FAIL。
4. 同脚本 `cwdIndependent` 分支恒不触发且不计入 `ok`（死码）。
5. `server/src/services/mcp/mcp-path-discipline.ts` `isResolvableArg` 只认 `scheme://` → `node:fs` / `mailto:` / `data:` / `urn:x` 被拼成 `<cwd>/...`。
6. `isPathLike`（env 侧）与 args 侧口径不一致（两套 scheme 正则）。
7. args 的 `--flag=<值>` 被 `startsWith('-')` 整体豁免、不解析也不告警；注释仍写旧口径。

## 方向二 · 验证面/闸门清单

- 新增 `server/tests/r130-mutation-fixture-sync.test.ts`：夹具 find 串必须与源脚本 ROOT/DIR 行同构（防再次 FIXTURE-ERROR）。
- 新增 `server/tests/r130-dogfood-probe-guard.test.ts`：正常实现下探针绿 + 换成 `_r130_broken_resolver.mjs`（退回 `path.resolve(cwd, arg)`）时探针必须红。
- 扩充 `server/tests/mcp-arg-flags.test.ts`：C3 scheme 用例 2 条、C4 边界用例 3 条。
- 破坏夹具 `_r128_mutation_probe.mjs` 重跑：3/3 KILLED。

## 变更单表

| 单号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据 | 闸三问 |
|---|---|---|---|---|---|---|
| R130-C1 | 修复 | 裸奔#（夹具失配） | `docs/review/_r128_mutation_probe.mjs:82` | 旧 find 串 → 与 `_r122_dogfood.mjs` ROOT 行同构 | 同构测试绿 + 破坏夹具 3/3 KILLED 且无 FIXTURE-ERROR | 判据=同构测试；闸门=破坏夹具；账本=本节 |
| R130-C2 | 修复 | 裸奔#（探针假绿/死码） | `docs/review/_r122_dogfood.mjs` | 手工复算 + 符号检查 → 加载真实 TS 实现按行为断言；exists 只判路径项；cwd 与不变式计入 ok | 正常绿 + 破坏桩下红 | 判据=guard 测试；闸门=破坏桩；账本=本节 |
| R130-C3 | 修复 | 空转#（口径不一） | `server/src/services/mcp/mcp-path-discipline.ts` | 只认 `scheme://` → 单点 `hasUriScheme` 供 args/env 共用 | `mcp-arg-flags.test.ts` 新用例绿 | 判据=单测；闸门=vitest；账本=本节 |
| R130-C4 | 修复 | 空转#（边界豁免） | 同上 `resolveArg` | flag 整体豁免 → `--flag=<路径>` 右侧归一，裸值明确豁免并写清注释 | 边界用例绿（空串/`-`/`--`/`./rel`/`../x`/`file://`/`--path=./x`/显式 cwd） | 判据=单测；闸门=vitest；账本=本节 |

## 逐单红 → 绿读数

- **R130-C1**：红 `tests/r130-mutation-fixture-sync.test.ts` 1/2 failed（M3 find 串未命中）→ 改 M3 find 串 → 绿 2/2；`node docs/review/_r128_mutation_probe.mjs` 基线 GREEN、M1/M2/M3 全 KILLED，无 FIXTURE-ERROR（`破坏夹具：3/3 KILLED；基线 green=true`）。
- **R130-C2**：探针改写后 `node docs/review/_r122_dogfood.mjs` → `PASS 自用验用`（resolver 指向真实 `.ts`）；`tests/r130-dogfood-probe-guard.test.ts` 2/2（含破坏桩分支：旧行为下 `FAIL 自用验用`、exit≠0）。
- **R130-C3**：红 `tests/mcp-arg-flags.test.ts` 6/9（`node:fs` 等被拼成 `C:\repo\server\node:fs`）→ 抽单点 scheme 判定 → 绿 9/9。
- **R130-C4**：同批红 3 例（`--path=./x` 未归一）→ `resolveArg` 契约 → 绿 9/9。

## 回归与闸门

| 项 | 读数 |
|---|---|
| `tsc --noEmit`（server） | 0 errors |
| `tests/mcp-arg-flags.test.ts` | 9/9 |
| `tests/r130-mutation-fixture-sync.test.ts` | 2/2 |
| `tests/r130-dogfood-probe-guard.test.ts` | 2/2 |
| `tests/probe-root-anchor.test.ts` | 8/8 |
| `node docs/review/_r122_dogfood.mjs` | exit 0 · PASS |
| `node docs/review/_r128_mutation_probe.mjs` | 3/3 KILLED · 基线 GREEN |
| 全量 `agent.verify(server,test)` | UNEXEC（本机 >600s 超时，按规程禁止跑） |

## 交付物

- 修复：`docs/review/_r128_mutation_probe.mjs`、`docs/review/_r122_dogfood.mjs`、`server/src/services/mcp/mcp-path-discipline.ts`
- 判据：`server/tests/r130-mutation-fixture-sync.test.ts`、`server/tests/r130-dogfood-probe-guard.test.ts`、`server/tests/mcp-arg-flags.test.ts`（扩充）
- 破坏桩：`docs/review/_r130_broken_resolver.mjs`
- 价值校验：`docs/review/value-check.json`（R130-C1..C4）
- 流水：`docs/review/ledger-rounds.md` 轮 130 段

## 剩余 backlog

- 全量 server 套件未在本机跑（>600s），待 CI/夜间跑复核。
- `docs/review/_r130_break_check.mjs` 仅在本地临时存在，未入库（判据测试已覆盖）。
- `_r122_dogfood.mjs` 的 `cwdIndependent` 目前只对「配置里声明了 cwd」的 server 生效；真实配置未声明 cwd，故该分支读数为 `null`（约定：不定期比对，等配置出现 cwd 时自动生效）。
