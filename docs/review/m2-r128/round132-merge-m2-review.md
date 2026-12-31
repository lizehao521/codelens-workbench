# 轮 132 并 main · M2 复核（合并 `fd0d410` / 记录 `33bb6bd`）

- 审查对象：`main` 合并提交 `fd0d410`（父：`a2d2c0d` main 预合并态 × `05fc746` rsi-a 尖端）与随后的记录提交 `33bb6bd`。
- 审查方式：记录方单方 M2 只读对抗复核（不依赖被审方自述）；复跑读数取自合并后根目录工作区（`main` @ `33bb6bd`）。
- 结论一句话：合并完整、6 个冲突的取舍与预登记决策一致、行为面无回归；无 P0/P1；1 条 P2 文档指针（已修），2 条既有 P2 维持。

## 一、合并完整性

| 核对项 | 读数 | 判定 |
|---|---|---|
| 合并父提交 | `fd0d410` 双亲 = `a2d2c0d`(main) + `05fc746`(rsi-a) | ✅ |
| 合并带出的文件 | 相对 `a2d2c0d` 共 23 文件（另笔 `33bb6bd` 4 文件）；无噪声文件（`codelens-run/`、`_r128_mut.json`、`service-audit.jsonl` 未入库） | ✅ |
| rsi-a 32 文件 vs 合并 diff | 22 个带差分（+1 新建 `round129-rsi-a-round.md`）；10 个无差分：5 脚本 + 2 txt 与 rsi-a 逐字一致（`git diff rsi-a -- <file>` 空），3 个为约定保留 main 版（`_r127_sum.mjs`、`probe-root-anchor.test.ts`、`round129-rsi-round.md`） | ✅ |
| 冲突残留 | 全仓 `<<<<<<<` / `>>>>>>>` 0 处 | ✅ |
| 第二笔提交 | `33bb6bd` 仅 4 文件：`.self-upgrade/backlog.json`、`.self-upgrade/ledger.jsonl`、`CODELENS-RUN-ISSUES.md`、`scripts/start-dual-codelens.ps1`（属「带上后台产出」） | ✅ |

### 6 个冲突的取舍与复核

| 文件 | 取法 | 复核 |
|---|---|---|
| `docs/review/_r122_dogfood.mjs` | 取 rsi-a 版（R130-C2 行为化：加载真实解析器 `resolveServerEntryPaths`/`classifyMcpArg`/`resolveSpawnEntry`；ROOT=仓库根） | 实跑正常 PASS rc0、`_r130_broken_resolver` FAIL rc1、`_r132_broken_wiring` FAIL rc1；`probe-root-anchor` ⑥ 根锚定静态契约仍绿 |
| `docs/review/_r128_mutation_probe.mjs` | 取 rsi-a 版（R132-C4：JSON 写 `os.tmpdir()`、M3 find 串对齐新 ROOT 行、清 `_r128_mut.json`） | 实跑基线 GREEN、M1/M2/M3 3/3 KILLED；跑完仓库无 `_r128_mut.json` 残留 |
| `docs/review/_r127_sum.mjs` | 保留 main 版（R129 续做：`--out=` 支持） | probe-root-anchor ⑧ 夹具自建分支（带 `--out=`）实跑绿 |
| `server/tests/probe-root-anchor.test.ts` | 保留 main 版（⑧ 带 R127-C4 夹具自建 + `--out=`；rsi-a 版为简化版） | 靶区 10 文件 60/60（含该文件） |
| `RSI-REVIEW-LOG-NEW.md` | main 块 + rsi-a 轮 129 块并存（+16 行） | 无重复、无截断；rsi-a 块内指针已改为 `round129-rsi-a-round.md` |
| `docs/review/round129-rsi-round.md`（add/add） | main 版保留原名；rsi-a 线记录另存 `round129-rsi-a-round.md` 并加头注明 | 两文件俱在；`ledger-rounds.md` 双向条目自动合并保留（+29 行） |

## 二、独立复跑读数（main @ `33bb6bd` 根目录树）

| 项 | 读数 |
|---|---|
| 靶区 vitest（10 文件：probe-root-anchor / r122-dogfood-root / r130-dogfood-probe-guard / r130-mutation-fixture-sync / r132-dogfood-wiring / r132-gate-root-cli / mcp-arg-flags / mcp-path-discipline / mcp-spawn-entry / check-change-forms-f57） | **60 passed (60)** |
| 闸相关回归（6 文件：gate-root-resolve / check-value / check-change-forms / gate-self-tests / file-size-ratchet-exempt-growth / file-size-tighten-reason） | **51 passed (51)** |
| `node docs/review/_r122_dogfood.mjs`（正常 / 破坏解析器 / 破坏接线） | PASS rc0 / FAIL rc1 / FAIL rc1 |
| `node docs/review/_r128_mutation_probe.mjs` | 基线 GREEN；M1 `[⑦]`、M2 `[⑥,⑧]`、M3 `[⑥]` → **3/3 KILLED**；无残留 |
| `node scripts/check-value.mjs` | PASS 6/6（23 条在管） |
| `node scripts/check-value.mjs --root=<repo>/server` | 告警「指向的是 server 目录…已按仓库根处理」+ PASS |
| `node scripts/check-file-size.mjs` | PASS（1802 文件 / 0 越线） |
| `node scripts/check-change-forms.mjs` | PASS 8/8 |
| `tsc --noEmit`（server） | exit 0 |

## 三、发现

| 编号 | 级别 | 位置 | 问题 | 证据 | 处置 |
|---|---|---|---|---|---|
| M2-R1 | P2 | `docs/review/round129-rsi-a-round.md:66` | 「轮次记录」表格行仍写 `round129-rsi-round.md`（改名后指向 main 另一条同号记录） | 读码 | **已修**：改指 `round129-rsi-a-round.md`（纯文档一行，不影响判据/闸） |
| M2-R2 | P2（既有，非本次引入） | `docs/review/_r122_dogfood.mjs` `--root=` | 取 rsi-a 版后 `--root=<repo>/server` 仍 ENOENT（与三闸的 `gate-root` 自动纠正不一致）；旧调用方语义变更已有 M2 F9 / R130-B2 登记 | 读码 + 既有登记 | 维持既有 P2；仓内无旧调用方（grep 仅测试/文档） |
| M2-R3 | P3（观察） | `scripts/lib/gate-root.mjs` | `resolveGateRoot` 返回 `correctedFrom` 未写入 JSDoc `@returns` | 读码 | 记录不改码，留后续轮 |

## 四、终态

- **P0：0 ／ P1：0 ／ P2：2（1 新文档指针已修 + 1 既有维持）／ P3：1（观察）**。
- 合并结果与 rsi-a 产出、main 既有变更的约定一致；记录/后台产出已随 `33bb6bd` 入库。
- 遗留不变：全量单进程 safe-delete 汇总计数隔离、基线既存 10 条环境/数据面同步（详见 `round132-rsi-round.md`）。
