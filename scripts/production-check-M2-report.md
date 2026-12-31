# T-10 生产落地检查单自动化 · M2 对抗互审闭环报告

> 日期：2026-12-30 · 归因：attribution=human（用户指令「继续，无需询问我，一切按照产品线」）
> 产物：`scripts/production-check.mjs`（297 行）、`scripts/production-check.test.mjs`（217 行 / 28 条测试）
> 状态：五项实跑全 PASS；判据 28/28 PASS；进化树节点 `m2-t10` 已写入 `docs/evolution/evolution-tree.json`

## 五项读数（实跑）

| 读数 | 判定 | 实测详情 |
|---|---|---|
| `build` | PASS | `npm run build exit 0` |
| `server` | PASS | `HTTP 200; db.ok=true, tables=39`（另校验 `pid` 属于自启子进程、`status=ok`、`fatals.total=0`、`missingTables=[]`） |
| `http` | PASS | `GET / PASS; assets 7/7 200 (js=5)`（空壳 SPA 无 `/assets/*.js` → FAIL） |
| `browser_console` | PASS | `0 console errors (0 events); #root children=2`（Edge headless 实测，空白页判 FAIL） |
| `version_ssot` | PASS | `check-version-ssot exit 0` |

- 退出码：0=全 PASS，2=DEGRADED（含 UNEXEC，如 `--skip-build` 实测 exit 2），1=任一 FAIL；stdout 恒输出机器可读 JSON。
- 子进程与端口：`finally` 清理进程树与临时文件，不遗留孤儿 server。

## M2 交叉审查与裁决

| 级别 | 发现 | 归属与裁决 |
|---|---|---|
| P0 | `summarizeReadings([])` 返回 PASS（not ok 22），零执行假绿 | **改工具**：空数组、未知 status、null 条目一律 FAIL（fail-closed）；DEGRADED 只保留给明确的 UNEXEC 读数 |
| P0 | `runServer` 注入顶层 `tables` 绕过契约，忽略 `status=degraded` / `fatals.total>0` / `missingTables`（`health.controller.ts:63-94` 证实存在 `db.ok=true` 却 degraded 通路） | **改工具**：归一化 `db.tables` 后仍交 `classifyHealth`，并加 `pid === child.pid`、`status==='ok'`、`fatals.total===0`、`missingTables=[]` 四道防线 |
| P1 | `--port` 被占用时可能验到他人服务；空壳 SPA 无 assets 放行；非 Win 仅 SIGTERM 单 PID | 已加 `pid` 校验与 `/assets/*.js ≥ 1` 防线；进程树清理保留 Windows `taskkill /T /F` + POSIX `SIGTERM` |
| P1 | 28 条测试全绕过 CLI，无 `--skip-build` 子进程冒烟 | 本轮以真实 CLI 全量实跑（5/5 PASS）与 `--skip-build`（DEGRADED/exit 2）补足；测试侧冒烟列为后续加固 |
| P2 | `parseBrowserPath` 非严格 `===true`；浏览器 launch 无超时；异常分支无 stdout JSON | 全部改为严格判定、30s launch 超时、异常输出 `{status:'FAIL', readings:[], error}` JSON |

## 验证

- `node --test scripts/production-check.test.mjs` → **28/28 PASS**
- `node scripts/production-check.mjs` → **5/5 PASS**（exit 0）
- `node scripts/production-check.mjs --skip-build` → **DEGRADED**（exit 2，`build=UNEXEC`）
- `check:file-size` 300 行 ≤300；`node scripts/evolution-tree.mjs check` → `PASS: 5 nodes, frontier=m2-t10`

## 契约盲区（留痕）

- `classifyHealth` 按契约只判 `db.ok` 与 `tables`，`status='degraded'` 的额外拦截放在 `runServer` 而非纯函数；后续若把「fatal=0」写进共享契约，需同步改工具与测试。
