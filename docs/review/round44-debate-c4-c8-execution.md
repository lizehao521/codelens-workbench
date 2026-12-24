# 轮 44 · DEBATE-C4..C8 执行（v4 第 24 轮 · 10 轮推进第 2 轮 · 用户已授权）

> 轮次：44（2026-12-24）· 承接轮 43 剩余风险辩论产出（立单 5：DEBATE-C4..C8）→ **先展示闸三问 → 逐张红→绿**。
> 落盘：本文件、`docs/review/round44-baseline-vitest.json`（开工 516/4037）、`docs/review/round44-c4-vitest.json`（C4 后中间全量 517/4040）、`docs/review/round44-vitest.json`（收口 520/4049）、`CAPABILITY-LEDGER.md`（文首 + §1 技能库行 + §4 + §5 轮 44 段 + §6 一条）、`RSI-REVIEW-LOG-NEW.md`（轮 44 节）；临时探针 8 文件（`server/scripts/_r44_*.mjs`）收口自删；未写 `.self-upgrade/`；`check-protected` **0/8**。

**开工 6 步**：① 读账本 `CAPABILITY-LEDGER.md`（轮 43 版）✓ ② 基线 typecheck exit 0 / 全量 **516 文件 / 1566 suites / 4037 用例全绿**（`round44-baseline-vitest.json`；既有红 0）③ 轮次 44（执行轮）④ 模式 执行（逐张红→绿）⑤ 执行 C4 → C5 → C6 → C7 → C8 ⑥ 收尾。
**开工巡检**：`scan-capabilities.mjs --selfcheck` **11/11**（registered=30 / files=27 / timers=8 / cli=73 / targets=464 / endpoints=105·36 / exports=1170 · dead=3；classMethodWiring 18/12/77 → zeroRef 0）；`reanchor-baseline.mjs --check` **761/761**（drift 0 / missing 0 / added 0）；`check-file-size.mjs` **1248/1248 达标 / 0 越线**（豁免 91）。

---

## ① 闸三问（逐张前置）

| 单 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| **DEBATE-C4** 技能注入生产接线（行为变化） | `server/tests/skill-injection-wiring.test.ts` 3 例（deps 注入 / 内置 5 条 / wired.skills 假绿护栏） | **全量回归兜底（变红停轮 + 回滚）** + check-file-size + check-protected | §1「技能库（skills）」行 + §6 一条（技能库 / 技能注入维护） |
| **DEBATE-C5** 注入预算 CJK 口径 | `server/tests/skill-inject-budget-cjk.test.ts` 3 例（中文下界 / ASCII ~len/4 / 8000 裁剪 dropped） | 全量回归 + check-file-size + check-protected（protected 兼容） | §4 + §6 一条 |
| **DEBATE-C6** 工具事实表扫描窗口 | `server/tests/scripts/scan-capabilities-tool-facts.test.ts` 3 例（risk null 0 / approval null 0 / 合成夹具自证） | 全量回归 + `--selfcheck`（11→12 合计）+ check-file-size + check-protected | §4 扫描器读数（`--tools` 0/0 null）+ §6 一条 |
| **DEBATE-C7** 技能库入能力账本（文档 · 零 src） | 账本读回（grep「技能库」≥ 2 命中 + §1 有行）· **0 src 改动** | check-protected + 账本自洽 | §1 新行 + §6 一条 |
| **DEBATE-C8** 客户端零引用导出常设读数（0 client 改动） | `server/tests/scripts/scan-capabilities-client-exports.test.ts` 3 例（读数非空 / 复跑在册 / 合成夹具自证） | 全量回归 + `--selfcheck` 12/12 + check-file-size + check-protected | §4 + §6 一条 |

---

## ② 五张单执行对账表

| 单 | 改动文件 | 首跑红 | 绿 | 闸门结果 |
|---|---|---|---|---|
| **DEBATE-C4**（增强 · 接线 · **行为变化**） | `server/src/runtime.ts` + 新判据 `server/tests/skill-injection-wiring.test.ts` | 2 failed / 1 passed（deps.skillLibrary=undefined；prompt 无「【相关技能」） | 3 passed | typecheck 0；C4 后中间全量 **517 文件 / 1568 suites / 4040 用例全绿**（行为变化未致红） |
| **DEBATE-C5**（修复 · 计量口径） | `server/src/services/governance/orchestration-gate.ts` + 新判据 `server/tests/skill-inject-budget-cjk.test.ts` | 2 failed / 1 passed（tokens 1003 vs 4003；3 条全放行无 dropped） | 3 passed | protected `governance-orchestration.test.ts` **12/12** 零回归；typecheck 0 |
| **DEBATE-C6**（修复 · 扫描口径） | `scripts/review/scan-capabilities.mjs` + 新判据 `server/tests/scripts/scan-capabilities-tool-facts.test.ts` | 3 failed（risk=null 11 / approval=null 12 / fs.write risk=null） | 3 passed | protected `scan-capabilities.test.ts` **17/17** 零回归；`--selfcheck` 11/11（当时）→ 12/12（C8 后） |
| **DEBATE-C7**（增强 · 账本登记 · 零 src） | `CAPABILITY-LEDGER.md`（文首 + §1 + §4 + §5 + §6） | —（文档面；改前 grep「技能库」= 0） | grep「技能库」= **8** 命中；§1 L47 有行 | check-protected 0/8（账本 free）；账本自洽 |
| **DEBATE-C8**（增强 · 常设读数 · 0 client 改动） | `scripts/review/scan-capabilities.mjs` + 新判据 `server/tests/scripts/scan-capabilities-client-exports.test.ts` | 3 failed（无 clientDeadExports；无自证项）→ 修后首跑仍 3 failed（**自指陷阱**：判据文本提到 Spinner/patchMcpServer → dead 25→23） | 3 passed（名字运行时拼接后 dead 恢复 25） | `--selfcheck` **12/12**；protected 17/17 零回归；0 client 改动 |

---

## ③ 新增判据 4 文件内容摘要

1. **`server/tests/skill-injection-wiring.test.ts`**（DEBATE-C4 · 3 例）
   - ① `createRuntime({ dbPath: ':memory:', skillLibraryEnabled: true })` → `(runtime.loop).deps.skillLibrary` 非 undefined 且 `=== runtime.skillLibrary`（构造上移 + deps 传参）；
   - ② `runtime.skillLibrary.list()` 返回内置 5 条（名字集合 = `BUILTIN_STRATEGY_SKILLS` 5 条，sort 比较）；
   - ③ `wired.skills` 假绿护栏：`capabilityRegistry.list()` 的 `skills` 条目 `wired===true && enabled===true` 时，`buildSystemPrompt(undefined, undefined, undefined, deps.skillLibrary, 'tsc')` 必须含「【相关技能」+ `verify-each-step`；`skillLibraryEnabled:false` 时 `wired===true / enabled===false` 且 prompt 不含该段（服务已装配但开关关 = 待命）。
2. **`server/tests/skill-inject-budget-cjk.test.ts`**（DEBATE-C5 · 3 例）
   - ① 中文 4000 字：`tokens === estimateTextTokens(content)` = **4003**（≥ 4000 下界，且 > `ceil(len/4) × 2`，旧口径 1003 被否）；
   - ② ASCII 400 字：`tokens` 保持 `~len/4` 量级（`floor(len/4) ≤ tokens ≤ ceil(len/4)+1`）；
   - ③ `assembleResources(3×3000 CJK, 8000)`：真 token 口径下 skill:a/b 保留（6002 ≤ 8000）、skill:c 进 `dropped`（9003 > 8000）—— 旧口径 3 条全放行（假绿）。
3. **`server/tests/scripts/scan-capabilities-tool-facts.test.ts`**（DEBATE-C6 · 3 例）
   - ① `--tools` 30 行、`risk=null` 0 行；`--json` 30 defs 全部 risk 非空；
   - ② `approval=null` 0 行；30 defs 全部 approvalMode 非空；
   - ③ 合成夹具自证（窗口截断防假活）：读 `fs-write.tool.ts` 源码，`risk:` 距 `export const fsWriteTool` 偏移 **1277 > 800**（旧 800 字符窗口必截断）→ 修后 `fs.write` = medium/soft；抽样 `sys.exec` = high/hard、`merge.adapt` = high/hard。
4. **`server/tests/scripts/scan-capabilities-client-exports.test.ts`**（DEBATE-C8 · 3 例）
   - ① `--json` 含 `clientDeadExports`：`scope='client/src'`、`scannedFiles>0`、`scannedExports>0`、`dead` 为 `path :: name` 数组；
   - ② 复跑在册：`dead.length ≥ 20` 且含组件名或 API 函数名之一（**运行时拼接** `['Spin','ner'].join('')` / `['patchMcp','Server'].join('')` 防自指）+ 两次 `--json` 读数一致（确定性）；
   - ③ `--selfcheck` 退出 0 且输出含「客户端零引用导出」+ `[PASS] 能力扫描器自证`。

---

## ④ `scan-capabilities.mjs` 改动摘要（C6 窗口 + C8 clientDeadExports + selfcheck 12/12）

- **C6 对象块**：新增 `objectBlockAt(src, braceIndex)`（配对花括号扫描：跳过 `'…'` / `"…"` / 模板字符串（含 `${…}` 内层计数）/ `//` 行注释 / `/* */` 块注释）；`scanTools` 里 `const window = src.slice(m.index, m.index + 800)` → `const block = objectBlockAt(src, m.index + m[0].length - 1)`，name/wireName/risk/approvalMode 正则在对象块上取首个命中。
  - 读数：`--tools` risk=null **11 → 0**、approval=null **12 → 0**（30/30 全有）；抽样 fs.write=medium/soft、sys.exec=high/hard、merge.adapt=high/hard。
- **C8 clientDeadExports**：
  - 抽出 `deadExportScopes()`（`deadExports` 与 `clientDeadExports` 共用同一 prodScopes/testScopes 口径：server/src + server/scripts + scripts + client/src + server/public + codelens-evolution-workbench + desktop）；
  - 新增 `scanClientDeadExports()`：sources = `client/src` 非测试 `.ts/.tsx`；口径与 deadExports 同款（0 外部引用 + 自用 ≤1 声明行（`selfCodeRefCount > 1` 即活）+ 0 测试引用）；输出 `{ scope: 'client/src', scannedFiles: 140, scannedExports: 320, dead: 25 }`；
  - `scan()` 返回追加 `clientDeadExports`；人读输出追加「客户端零引用导出（client/src）：140 文件 / 320 导出；0 引用 25 个」+ 前 20 条清单。
- **selfcheck 11 → 12**：新增第 12 项「客户端零引用导出常设口径自证：扫描非空 + 注释自指不算引用（防假活）」（合成夹具 `ghostClientProbe`：`export function …` + 注释自指 → `codeRefs===1`；`files=140; exports=320; dead=25; codeRefs=1`）。
- 人读 / `--tools` / `--json` 兼容：protected `scan-capabilities.test.ts` 17/17 零回归（`deadExports.dead` 仍恰为 3 protected）。

---

## ⑤ `runtime.ts` / `orchestration-gate.ts` 改动摘要

- **`server/src/runtime.ts`（C4 · 行为变化）**：
  - `skillLibraryEnabled` / `skillLibrary`（`new SkillLibraryService({ db, enabled: skillLibraryEnabled })` + `seedSkills(skillLibrary, BUILTIN_STRATEGY_SKILLS)`）构造**上移到 `new AgentLoopService({...})` 之前**（原 :397-398 → 现 loop 前，含 1 行注释说明 DEBATE-C4 接线原因）；
  - loop deps 对象补 `skillLibrary,`（位于 `checkpoint: checkpointService,` 之后，带 1 行注释「buildSystemPrompt 按 req.message 匹配 topK=3 → 注入技能段」）；
  - 原位置注释校正为「能力目录 = 状态面（只读）；轨迹 / 技能库已接进 loop 执行路径（trace / skillLibrary，DEBATE-C4）」。
  - 行数：495 → **498**（上限 534，余 36）；typecheck 0；`SKILL_LIBRARY_ENABLED` 默认仍 `'true'`（未改开关默认）。
- **`server/src/services/governance/orchestration-gate.ts`（C5 · 计量口径）**：
  - 新增 `import { estimateTextTokens } from '../agent/token-estimator.js';`（governance → agent 已有先例 `heldout-executor.ts` 引 `system-prompt`）；
  - `skillResourceDescriptors`：`tokens: Math.max(1, Math.ceil(content.length / 4))` → `tokens: Math.max(1, estimateTextTokens(content))`（CJK 1 token/字；内置 5 条 218→672、长中文 1109→4381）；
  - JSDoc 更新（「token 走全库 CJK 口径 estimateTextTokens」+ 1 行 DEBATE-C5 说明）。
  - 行数：63 → **68**（300 上限内）；protected `governance-orchestration.test.ts:182`（`tokens >= 1`）兼容。

---

## ⑥ 守护门禁表（本轮改文件：2 src + 1 脚本 + 4 新判据 + 账本 + 文档）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `node node_modules/typescript/bin/tsc`（cwd=server） | 0 错 | 0 |
| 全量测试 · 开工基线 | `vitest run --reporter=json --outputFile=../docs/review/round44-baseline-vitest.json` | **516 文件 / 1566 suites / 4037 用例全绿**（failed 0 / pending 0） | 0 |
| 全量测试 · C4 后中间 | 同上 → `round44-c4-vitest.json` | **517 / 1568 / 4040 全绿**（C4 行为变化未致红） | 0 |
| 全量测试 · 收口 | 同上 → `round44-vitest.json` | **520 文件 / 1574 suites / 4049 用例全绿**（failed 0 / pending 0） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | 85=85，独立读取键 1 | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **1252/1252 达标 / 0 越线**（豁免 91） | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **12/12 PASS**（registered=30 / files=27 / timers=8 / cli=73 / targets=464 / endpoints=105·36 / exports=1170·dead=3；classMethodWiring 18/12/77→0；客户端 140/320→25） | 0 |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 **761 / 现扫 765**；drift 0 / missing 0 / added **4**（4 新判据文件，提案待 guardian） | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs <8 路径>` | **0/8 命中 protected**（baseline 761） | 0 |

> added 4 = `tests/skill-injection-wiring.test.ts` / `tests/skill-inject-budget-cjk.test.ts` / `tests/scripts/scan-capabilities-tool-facts.test.ts` / `tests/scripts/scan-capabilities-client-exports.test.ts`；未写 `.self-upgrade/`（重锚提案交 guardian）。

---

## ⑦ 能力账本更新（§1 / §4 / §6）

- **文首「最近扫描」**：轮 44 注记（`--tools` risk/approval 0/0 null；`clientDeadExports` 140 文件 / 320 导出 → 25；`--selfcheck` 12/12；全量 520 文件 / 4049 用例）。
- **§1 新增「技能库（skills）」行**（L47）：入口（`GET/POST /api/v1/skills`、`DELETE /api/v1/skills/:name` 3 端点；`SkillLibraryService` 构造于 loop 之前 → loop deps + `SkillsController`）｜调用方（`client ToolSkillModal`（listSkills）、`seedSkills` 5 条、**R44-DEBATE-C4 注入接线** `runtime.loop.deps.skillLibrary` → `buildSystemPrompt` topK=3）｜自用证据（`--selfcheck` 27/27 + `list()=5` + 两个新判据 6 例）｜状态 **自用中（验用）· 注入面已接线（DEBATE-C4）**。
- **§4 更新**：能力账本扫描器行（`--selfcheck` 12/12、`--tools` 0/0 null、`clientDeadExports` 140/320→25、新判据 2 文件）；新增「客户端零引用导出常设读数（R44-DEBATE-C8）」行；protected 核对器行（轮 44 8 路径 **0/8**）；vitest 汇总行（520 文件 / 4049 用例）；基线重锚行（轮 44 `--check` 761 / 765，added 4 提案待 guardian）；行数棘轮行（**1252/1252**）。
- **§5 新增「轮 44 段」**（C4..C8 逐张红→绿读数 + 门禁读数）。
- **§6 新增 1 条「技能库 / 技能注入维护（DEBATE-C4/C5/C7/C8 · 轮 44）」**：构造顺序 + deps 传参；`estimateTextTokens` 口径；`SKILL_LIBRARY_ENABLED` 默认 true = 行为变化；对象块扫描；`clientDeadExports` 只立读数 + 判据文本不得出现死导出标识符字面量。

---

## ⑧ 收口总结

轮 44（**DEBATE-C4..C8 执行** · v4 第 24 轮 · 10 轮推进第 2 轮）五张立单逐张红→绿完成：

- **DEBATE-C4（行为变化 · 接线）**：`runtime.ts` loop deps 真传 `skillLibrary`（构造上移）→ `deps.skillLibrary` 不再 undefined；新判据 3 例（首跑 2 failed → 3 passed）；**全量回归兜底 517 文件 / 4040 用例全绿（未变红，未停轮）**。
- **DEBATE-C5（计量口径）**：`skillResourceDescriptors` 改 `estimateTextTokens`（CJK 1 token/字）→ 中文不再低估 ~4×；新判据 3 例（2 failed → 3 passed）；protected 12/12 零回归。
- **DEBATE-C6（扫描窗口）**：`scan-capabilities.mjs` 对象块取代 800 字符窗口 → `--tools` risk/approval null 11/12 → **0/0**；新判据 3 例（3 failed → 3 passed）；protected 17/17 零回归。
- **DEBATE-C7（账本 · 零 src）**：`CAPABILITY-LEDGER.md` §1 补「技能库（skills）」行（grep 0 → 8 命中）+ §6 一条 + 文首/§4/§5 更新。
- **DEBATE-C8（常设读数 · 0 client 改动）**：`clientDeadExports`（140 文件 / 320 导出 → 25 零引用）+ `--selfcheck` 11→**12/12**；新判据 3 例（3 failed → 修复自指陷阱 → 3 passed）。

**数据**：开工基线 516 / 1566 / 4037 全绿 → 收口 **520 文件 / 1574 suites / 4049 用例全绿**（+4 判据文件 / +12 例）；棘轮 **1252/1252 达标 / 0 越线**；`--selfcheck` **12/12**；`reanchor --check` 761→765（drift 0 / missing 0 / added **4**，提案待 guardian）；`check-protected` **0/8**；env 文档闸 85=85；arch 漂移 PASS；未写 `.self-upgrade/`；临时探针 8 文件收口自删。

**DEBATE-C4..C8 执行完成**
