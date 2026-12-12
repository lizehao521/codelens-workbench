# RSI 审查轮次测试运行备注（2026-12-10）

> 归属：本轮「全量质量与逻辑审查 + 精炼重构」的测试说明附件。
> 约束：`tests/` 属人所有，本轮**未改动任何测试文件**；所有命令均为只读运行。
> 证据口径：跑过写 PASS/FAIL；未跑写 UNEXEC，不把「条件不具备」写成通过。

## 1. 本轮改动的可执行对抗断言（一次性探针）

- 目的：在 LLM 对抗服务（code.review / fullstack.adapt）上游 503 不可用时，
  用可执行断言替代「口头对抗」，核对四条边界不变式：
  1. `replace` 原样命中优先、CRLF/LF 归一化仅作 0 命中兜底、多形态命中返回歧义哨兵；
  2. 空 `oldText` 不得进入扫描死循环；
  3. SSRF IPv6 必须拒绝 `ff00::/8` 与 `::/96`（IPv4-compatible），不得误杀公网地址与 `::ffff:` 公网映射；
  4. wire 工具名修剪后不得含 `__`，末字符必须是字母或数字。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe.ts
  ```
- 预期结果：`probe: 18/18 passed`，退出码 0。
- 实跑结果（2026-12-10）：PASS，18/18。
- 备注：`tmp/rsi-probe.ts` 是一次性文件，不属于产品代码，可在本轮结束后删除。

## 2. server 定向用例（改动面）

统一运行方式（单文件，避免整包跑撞工具超时）：

```bash
cd server && node node_modules/vitest/vitest.mjs run <文件> --reporter=dot
```

| 用例 | 目的 | 预期 | 实跑 |
| --- | --- | --- | --- |
| `tests/behavior-fs.test.ts` | create/read/list/overwrite 全链路 | 1/1 绿 | PASS |
| `tests/fs-write-git-guard.test.ts` | `.git/hooks`、`.git/config` 写入必须拒 | 9/9 绿 | PASS |
| `tests/fs-write-purge.test.ts` | purge 保留空目录、根不可 purge | 4/4 绿 | PASS |
| `tests/tool-fs-path-hint.test.ts` | 路径越界提示可执行 | 2/2 绿 | PASS |
| `tests/self-upgrade/fs-write-replace.test.ts` | replace 命中/替换/回读 | 8/8 绿 | PASS |
| `tests/self-upgrade/fs-replace-empty-oldtext.test.ts` | 空 oldText 立即拒（不得挂死） | 3/3 绿 | PASS |
| `tests/self-upgrade/fs-replace-match-count.test.ts` | 命中次数契约 | 6/6 绿 | PASS |
| `tests/self-upgrade/fs-write-error-next-action.test.ts` | 错误码 → nextAction 建议 | 7/7 绿 | PASS |
| `tests/self-upgrade/fs-write-json-escape-recovery.test.ts` | JSON 转义损坏的恢复路径 | 18/18 绿 | PASS |
| `tests/self-upgrade/fs-delete-dir-requires-recursive.test.ts` | 目录删除必须显式 recursive | 6/6 绿 | PASS |
| `tests/self-upgrade/file-batch-atomicity.test.ts` | 批量文件写入失败不半途落盘 | 2/2 绿 | PASS |
| `tests/ssrf-guard.test.ts` | SSRF 五重校验与 IPv6 黑名单 | 11/11 绿 | PASS（含本轮新增边界） |
| `tests/agent-baseurl-ssrf.test.ts` | Agent baseURL 不得指向内网 | 2/2 绿 | PASS |
| `tests/sandbox-attack.test.ts` | symlink/越界/敏感目录攻击面 | 5/5 绿 | PASS |
| `tests/sandbox-grants.test.ts` | 一次性授权并入 allowDirs | 6/6 绿 | PASS |
| `tests/data-plane-access.test.ts` | 数据面访问控制 | 4/4 绿 | PASS |
| `tests/call-resolver-live-exempt.test.ts` | 审批豁免运行中即时生效（引用不得失效） | 1/1 绿 | PASS |
| `tests/tool-forge.test.ts` | 宏工具创建/使用/回收 | 19/19 绿 | PASS |
| `tests/sys-exec.test.ts` | 白名单命令、进程树终止 | 37/40（3 skip） | PASS（skip 非失败） |
| `tests/error-handler.test.ts` + `tests/expression-parser.test.ts` | 统一错误壳 / 表达式边界 | 17/17 绿 | PASS |

## 3. client 定向用例

```bash
cd client && node node_modules/vitest/vitest.mjs run <文件> --reporter=dot
```

| 用例 | 目的 | 预期 | 实跑 |
| --- | --- | --- | --- |
| `tests/api-http-guard.test.ts` | 错误体解析/脱敏/超时 | 4/4 绿 | PASS |
| `tests/tool-approval-effect.test.ts` | 审批副作用与状态机 | 15/15 绿 | PASS |
| `tests/use-async-data.test.ts` | 异步数据竞态与卸载 | 6/6 绿 | PASS |
| `tests/layout-states.test.ts` | 布局空/错/载入态 | 6/6 绿 | PASS |
| `tests/markdown-xss.test.ts` | Markdown 渲染 XSS 防护 | 4/4 绿 | PASS |

## 4. 闸门与静态检查

| 检查 | 运行方式 | 预期 | 实跑 |
| --- | --- | --- | --- |
| server 类型 | `cd server && npx tsc --noEmit`（本环境用 type_check 工具等价执行） | 0 error | PASS |
| client 类型 | `cd client && npx tsc --noEmit` | 0 error | PASS |
| 行数棘轮 | `cd server && node ../scripts/check-file-size.mjs` | 0 越线 | PASS（943/943，0 越线） |
| C1 元数据闸 | `cd server && node ../scripts/check-task-metadata.mjs` | PASS | PASS（100/100 覆盖） |
| 工具清单契约 | `cd server && node --import tsx ../scripts/assert-tool-registry-contract.mjs` | 0 差异 | UNEXEC（脚本依赖 `p-limit`，根目录未安装 node_modules；未在只读约束下补装） |
| 运行态视图 | `cd server && node scripts/check-runtime-view.mjs` | 视图已部署时校验 | UNEXEC（视图未部署，脚本自身 skip） |
| 套件地板 | `cd server && node scripts/check-suite-floor.mjs` | 需要 krsi 二进制 | UNEXEC（krsi.exe 不可得） |
| eval 配置一致性 | `cd . && node scripts/check-eval-config.mjs` | 0 不一致 | FAIL（`server/.env` 的 DEEP_ASSESSOR_BASE_URL 与源码默认值不一致，环境项） |

## 5. 未执行项（UNEXEC）

- `cd server && npm run test:acceptance`：本运行态无法调用 npm/npx 全量跑（会撞工具超时），**未执行**；已用上述定向用例 + 行数闸 + 元数据闸覆盖改动面，不等于全量通过。
- `cd client && npm test`：同上，**未执行**全量 57 个文件；已定向跑关键 5 个。
- `bash scripts/e2e.sh` / Playwright：需要浏览器与端口编排，本轮**未执行**。
- LLM 对抗服务（`code.review` / `fullstack.adapt`）：上游 HTTP 503（CodeArts 临时凭据过期），**不可用**；已用第 1 节可执行探针替代。

## 6. 已知红灯（非本轮引入，需人处理）

1. `tests/self-upgrade/file-size-ratchet.test.ts` 的「清单里不得混进已达标文件」失败：
   `scripts/file-size-baseline.json` 仍保留 `server/src/utils/ssrf-guard.ts`（ceiling 301），
   而该文件已缩到 300（≤ 上限 300）。按 AGENTS：改这份清单需 `attribution=human`
   并重锚 `.self-upgrade/baseline.json`，本轮未代改。
2. `check:config` 的 `DEEP_ASSESSOR_BASE_URL` 不一致：属环境变量漂移，源码未改；
   需运维把 `server/.env` 与部署默认值对齐（或确认本地代理为有意配置）。