# 轮 134（R134-C1 / C2 / C3）M2 只读对抗复核 · 记录方

> 范围：`97f5bfa` → `10027c7`（R134-C1）→ `6d37e0d`（R134-C3）→ `cbab5c8`（轮 134 收口）。
> 基线 `ca44d75`；过程含两次宿主重启中断（23:46、00:24），记录方两次续跑同会话 `9a960bb7`。
> 方式：只读复核 + 复跑取证；不改判据、不动断言语义、不抬 ceiling。

## 结论

**通过。P0=0 / P1=0 / P2=1（VITEST 真值口径三处不完全一致，只记录）/ P3=3（只记录）。**

## 核对项

| 项 | 复核动作 | 结果 |
|---|---|---|
| 提交边界 | `git log 97f5bfa..cbab5c8` + `--name-status` | 3 笔提交、11 文件：`default-sandbox-root.ts`/`env.ts`（src，2 处）、新增 2 个判据测试、round134 记录 + value-check + 台账/主日志/状态行、ledger.jsonl（后台行）。未 amend 既有提交 |
| 判据是否被放宽 | `git diff --name-only 97f5bfa cbab5c8` | `scripts/`、`server/scripts/`、既有 `server/tests/` **零改动**；只新增 2 个测试文件。新测试无 `.skip/.only/.todo` |
| C1 代码 diff | 读 `10027c7` | `isVitestWorker()`（只认 `VITEST` 为 true/1）+ `nodeEnv==='test' \|\| isVitestWorker()`；`env.ts` 仅注释改写（压行数，未抬 ceiling）；新测试 3 例含 ① `test`→workspace ② `VITEST`+非 test→workspace ③ 无 VITEST→仓库推断（仓库根 `.git/package.json/client` 实判） |
| C3 代码 diff | 读 `6d37e0d` | `env.ts:395` 一行：`nodeEnv: source.VITEST ? 'test' : env.NODE_ENV`（注释说明 zod strip 后须读 source）；新测试 4 例（development/production+VITEST→test；无 VITEST 保持原值；test 原契约不变） |
| 新判据 + 受影响测试 | 复跑 8 文件（default-sandbox-root / test-runtime-node-env / suite-env-hermetic / workspace-context / project-instructions / memory-convention-versioning / observability-request-logging / check-change-forms） | **8 文件 / 70 用例 / 70 passed**（29.9s）——含收口报告里唯一负载超时红 `check-change-forms` F4（定向复跑绿） |
| final2 12 片自洽 | 逐片 JSON 相加 vs `final2.summary.json` | 12 片齐全，合计 **648 文件 / 4829 用例 / 4826 passed / 2 skipped / 1 failed**，与 summary 完全一致 |
| 唯一 1 fail 定性 | 读 summary + 复跑 | `check-change-forms.test.ts` F4 `TestTimeoutError: 60000ms`（分片负载态），定向跑同文件 **7/7 绿**；与报告定性一致（非本轮引入） |
| 三闸 | `check-value` / `check-file-size` / `check-change-forms --base=97f5bfa` | value PASS 6/6、file-size PASS（1804/1804 无越线，未抬 ceiling）、change-forms PASS 8/8（F4 判据先行 2 src ↔ 2 测试、F7 符号命中 2/2） |
| value-check 台账 | 读 R134-C1..C3 三条 | 字段齐、`alt_cost` 均为「低」；C3 标题已按实际实现订正（`source.VITEST ? 'test' : NODE_ENV`，9 处消费点） |
| 工作树残留 | `git status --short` | 仅未跟踪 `.tmp-r134/`（临时跑器产物），`r31/ r35/ r52-*` 等探针目录已不再生成 |
| 根因证据 | 读 round134 报告/主日志 | 判别实验（同 5 文件 56 用例：`development`→7 failed、`test`→0）、基线 10 红里 7 条同因、C3 打回 1 次（误读 zod strip 后的 `env.VITEST`）均如实记录 |

## P2（1 条，只记录，无实际影响）

1. **`VITEST` 真值口径三处不完全一致**：`default-sandbox-root.ts:20` 的 `isVitestWorker()` 只认 `'true'`/`'1'`（注释写「只认真值，空串 / 'false' / '0' 都不算」）；而 `env.ts:29`（`loadDotEnv` 守卫 `process.env.VITEST`）与 `env.ts:395`（`source.VITEST ? 'test' : ...`）都是 truthy 判断。提交信息、注释与 `value-check` 标题均称「与 `loadDotEnv` 守卫同口径」——严格说三处口径不一致：边界值 `VITEST='false'`/`'0'` 时 env.ts 会归一为 `test` 而 `defaultSandboxRoot` 仍走仓库推断。**实际 vitest worker 固定传 `VITEST='true'`，行为一致，无实际影响**；建议后续统一成一个 helper 或把注释措辞改严谨（未在本轮改动，避免记录方动代码）。

## P3（只记录，不改）

1. `.self-upgrade/ledger.jsonl` 在 `97f5bfa..cbab5c8` 范围内 **+4 行后台运行时写入**（`UPSTREAM_UNREACHABLE`，`nvidia/nemotron-3-ultra-550b-a55b` 404 探针记录）：2 行随 C1 代码提交 `10027c7` 带入、2 行随收口 `cbab5c8` 带入。混进代码提交降低纯净度，属「测试运行副作用入库」旧习。
2. **C2 为「零改动闭合」**（无独立提交，随 C1 生效），账本按 C2 单列条目——语义可接受；与轮 133 C1「零代码改动」同类形态。
3. CodeLens 自检 **H1–H5 未全绿**（H2/H3 未达、H1/H5 UNEXEC、build 未验）已如实写入报告与主日志，未进入软收敛；本轮未验证项维持记录（server+client tsc 0 错已由模型留读数）。
4. 分片负载态假红两条同族：`code-shape-ratchet`（final 前 5 片中出现，定向 15/15 绿、闸 PASS，final2 未再出现）与 `check-change-forms` F4（final2 出现，定向 7/7 绿）——已进 backlog S2（spawn 型判据负载态假红，attribution=human）。

## 未跑

- 未跑 server 全量（`test:acceptance` 超 600s）；final2 12 片为 CodeLens 实跑产物，记录方只做 JSON 逐片相加自洽复算与唯一失败定向复跑，未重跑 12 片。
- 未重跑 client tsc（模型收口报 0 错；本轮无 client 源码改动）。
