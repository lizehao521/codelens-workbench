# 轮 130 · M2 复审（snap4 / commit `48c5ff3`）

- 审查对象：wt-a 提交 `48c5ff3`（基线 `9259c4f`，10 文件 +400/−52），任务来源为 M2 snap1 开放的 4 条 P1（R130-C1..C4）。
- 审查路线：M2 异结构复核（记录方单方独立复算 + 对照 snap1 开放项逐条核销；被审方 CodeLens 未参与本次复审）。
- 结论一句话：**4 条 P1 全部实质修复、红→绿证据可复现；无 P0；新增 2 条 P2（2 处残留）与若干既有 P2 未动。**

## 一、逐单核销（记录方实测）

| 单 | 对应 snap1 项 | 声称 | 记录方复核 | 判定 |
|---|---|---|---|---|
| R130-C1 | P1 M2（M3 夹具失配） | M3 find 串同步，夹具 3/3 KILLED | 我实跑 `node docs/review/_r128_mutation_probe.mjs` → 基线 GREEN、M1/M2/M3 全 KILLED（`failed=[⑥]`），无 FIXTURE-ERROR；`git show 48c5ff3` 确认第 82 行已改为 `path.resolve(HERE, '../..')` | ✅ 关闭 |
| R130-C2 | P1 M3（探针假绿/`allExist`/死码） | 改加载真实 TS 实现、exists 只判路径项、cwd 计入 ok、破坏桩可打红 | 读码确认改用 `import(pathToFileURL(resolverPath))` 调真实 `resolveServerEntryPaths`；`exists` 仅对 `pathIdx` 调用；我实跑正常模式 `PASS 自用验用`、`CODELENS_MCP_RESOLVER=docs/review/_r130_broken_resolver.mjs` 模式 `FAIL 自用验用`；guard 测试 2/2 绿 | ✅ 关闭（残留 P2-1） |
| R130-C3 | P1 M4（`node:fs`/`mailto:` 等） | 单点 `hasUriScheme`，args/env 共用 | 读码确认 `URI_SCHEME_RE=/^[a-z][a-z0-9+.-]*:/i`，`resolveArg` 与 `isPathLike` 共用；`mcp-arg-flags.test.ts` 新增 node:/mailto:/data:/urn:/file: 与 env 同口径用例；实测 9/9 绿 | ✅ 关闭 |
| R130-C4 | P1 M5（`--path=./x` 与用例缺口） | `resolveArg` 契约 + 边界用例 | 读码确认 `--flag=<值>` 仅当右侧含分隔符/非绝对/无 scheme 才归一，注释重写；用例覆盖空串/`-`/`--`/`./rel`/`../x`/`file://`/`--path=./x`/显式 cwd；实测 9/9 绿 | ✅ 关闭（残留 P2-2） |

## 二、记录方独立复跑的读数（均在 wt-a 提交态上）

| 项 | 读数 |
|---|---|
| `node scripts/check-value.mjs --root=wt-a` | PASS 6/6 |
| `node scripts/check-file-size.mjs --root=wt-a` | PASS（无越线；提交未改 `scripts/file-size-baseline.json`） |
| `node scripts/check-change-forms.mjs --root=wt-a` | PASS 8/8；带 `--base=9259c4f` 仍 PASS 8/8（F4 判据先行 1↔3 覆盖、F7 符号命中 1/3） |
| 定向 vitest（7 文件：mcp-arg-flags / mcp-path-discipline / mcp-spawn-entry / r122-dogfood-root / r130-dogfood-probe-guard / r130-mutation-fixture-sync / probe-root-anchor） | **37 passed (37)** |
| `docs/review/_r128_mutation_probe.mjs` | 基线 GREEN；M1/M2/M3 全 KILLED；3/3 |
| `docs/review/_r122_dogfood.mjs`（正常 / 破坏桩） | exit 0 PASS / exit≠0 FAIL |
| value-check 条目 R130-C1..C4 | 4 条俱在：round=130、type=修复、`alt_cost` ∈ {低,高}、recheck 2027-01-25、exempt=false |
| 提交内容 | 10 文件全部与本轮相关；无噪声文件（round124/126 txt、service-audit.jsonl、codelens-run/ 未入库） |

## 三、新发现（仅记录、不改代码）

| 编号 | 级别 | 位置 | 问题 | 证据 | 建议 |
|---|---|---|---|---|---|
| R130-R1 | P2 | `server/src/services/mcp/mcp-path-discipline.ts` `resolveArg` | 以「右侧含分隔符」判定路径会误改**非路径 flag 值**：`--accept=text/html` → `C:\repo\server\text\html`；`--header=X-A/B` → `C:\repo\server\X-A\B`。R130 之前这类 `--flag=值` 是整体豁免的，属本轮新引入语义面 | 我用 `node --input-type=module` 直接 import 提交态模块复算，输出见上 | 契约再收紧（只归一 `./`/`../`/`.\`/`..\` 前缀或显式白名单 flag）或显式声明该启发式并在测试里固定「非路径斜杠值不改写」的预期 |
| R130-R2 | P2 | `docs/review/_r122_dogfood.mjs` cwd 独立性 | 契约要求「删除或真正验证 cwd 无关」，现改为「仅声明了 `cwd` 的 server 才比对」；真实 `mcp-servers.json` 无 `cwd` → 该分支对真实配置恒为 `null`，且 guardian 测试未覆盖「声明 cwd」路径 | 读 `mcp-servers.json`（1 server、无 cwd）+ 实跑探针输出 `cwdIndependent: null` | 在 guard 测试里补一条带 `cwd` 的最小配置夹具验证该分支真能判红 |
| R130-R3 | P2 | `server/tests/r130-dogfood-probe-guard.test.ts` | 用 `spawnSync(process.execPath, [dogfood.mjs])` 直接跑探针，而探针 `import()` 真实 `.ts` → 依赖 Node 的类型剥离（本机 v22.23.4 可用；旧 Node 22 会 `ERR_UNKNOWN_FILE_EXTENSION`，测试变红属环境原因） | 读码 + 本机 `node -v` = v22.23.4 | 在测试/README 注明 Node 下限，或探针在 import 失败时给出可辨识环境提示 |
| R130-R4 | P2 | 既有 backlog | `probe-root-anchor.test.ts` 硬编码本机路径、`--root=` CLI 语义（旧调用者传 server 目录会 ENOENT）、`_r128_mut.json` 探针临时产物未入库、`codelens-run/` 副产物 | 均与会话前状态一致 | 维持 backlog，下轮可收 |

交叉说明：`mcp-path-discipline.ts` 的 `URI_SCHEME_RE` 与探针里的 `URI_SCHEME_RE` 仍是两份（探针用于独立断言，未直接 import 该常量）——刻意保留的独立判据，可接受。

## 四、终态

- **P0：0**；**P1：0（snap1 的 4 条 P1 全部关闭）**；**P2：4（R1–R3 新登记 + R4 既有 backlog）**。
- 本轮提交 `48c5ff3` 的交付物、红→绿读数、闸门读数与记录方复测一致；全量 server 套件仍为 UNEXEC（>600s 超时，记录方亦未跑）。
- 下一轮增量复审以 `48c5ff3` 为基线。
