# RSI 第七轮审查交付日志

> 日期：2026-12-10
> 范围：server / client 全量代码的分层审查与精炼重构（静态闸门全量 + 关键面深读 + 定向用例）
> 约束：未改动 `tests/`、`scripts/`、`judge/`、`krsi/`、`rsi/`、`eval/`、`self-upgrade/`；未伪造账本与证据。
> 对抗模式：`code.review` / `fullstack.adapt` 上游 HTTP 503（CodeArts 临时凭据过期）不可用；改用「静态闸门 → 分层深读 → 修复 → 可执行探针反证」的三轮自递归对抗，探针 18/18 通过。

---

## P0（阻断验收）

### P0-1 `fs-write.tool.ts` 行数棘轮越线

- 位置：`server/src/tools/builtin/fs-write.tool.ts`
- 发现：修复前 369 行，棘轮上限 352 行（只许缩不许涨）；`node ../scripts/check-file-size.mjs` 实测 `[FAIL] 1 处越线`。
- 处置：把 `replace` 的命中扫描（行首偏移、二分定位、命中收集、CRLF/LF 归一化选择，共 42 行内联逻辑）抽离为纯函数模块 `server/src/tools/builtin/fs-replace-scan.ts`；工具侧改为一行 `scanReplace(original, oldText)` 调用。语义逐字对齐，仅新增空 needle 防御。
- 结果：`fs-write.tool.ts` 369 → **330 行**；`check-file-size` 转为 `943 个文件 / 943 达标 / 0 越线`。
- 数值说明：交付要求中写作「369→296」，与实测不符；最终实测为 **330 行**，以闸门输出为准，本日志不记 296。

---

## P1（逻辑 / 安全缺陷）

### P1-1 沙箱权限 `load()` 自比较导致回写分支永不可达

- 位置：`server/src/services/tools/sandbox-permission.service.ts:37`
- 发现：旧写法 `if (JSON.stringify(loaded) !== JSON.stringify(normalizeConfig(raw, this.sandboxRoot)))`，两侧同源、恒等 → 「规整剔除失效目录后写回单一事实源」永远不执行，脏目录长期留在库中。
- 处置：改为 `raw` 与 `loaded` 比较；不同则 `repo.set(loaded)`。
- 结果：失效目录在首次加载时会被规整并持久化，回写分支可达。

### P1-2 `update()` 重建配置对象，破坏引用稳定性

- 位置：`server/src/services/tools/sandbox-permission.service.ts:89`
- 发现：上一行注释明确「运行中的 CallResolver 持有的是这个对象的引用：必须原地更新」，但旧代码随后 `this.config = { allowDirs: validated, ... }` 重建对象；持有旧引用的调用方会读到旧 `allowDirs`。
- 处置：保持 `this.config` 引用不变，原地 `this.config.allowDirs = validated`，`autoApprove` 继续 `Object.assign` 原地合并。
- 结果：PUT 后运行中的 run 立即读到新配置；`tests/call-resolver-live-exempt.test.ts` 1/1 绿。

### P1-3 SSRF IPv6 黑名单缺两类

- 位置：`server/src/utils/ssrf-guard.ts` 的 `isBlockedIpv6`
- 发现：修复前未拦截 `ff00::/8`（IPv6 组播）与 `::/96`（IPv4-compatible，如 `::127.0.0.1`）；这两类地址可绕过「文本判断」落到本机/内网连接面。
- 处置：补两条判定：
  - `bytes.slice(0, 12).every((b) => b === 0)` → 拒绝 `::/96` 剩余部分（`::`、`::1` 已先行返回）；
  - `bytes[0] === 0xff` → 拒绝 `ff00::/8` 组播。
- 结果：可执行探针验证 `ff02::1`、`::127.0.0.1` 均 blocked；`::ffff:8.8.8.8`、`2001:4860:4860::8888` 未被误杀；`tests/ssrf-guard.test.ts` 11/11、`tests/agent-baseurl-ssrf.test.ts` 2/2 绿。文件保持 300 行（≤ 棘轮上限 300）。

---

## P2（健壮性 / 可维护性）

### P2-1 `fs-replace-scan` 空 needle 死循环防御

- 位置：`server/src/tools/builtin/fs-replace-scan.ts` 的 `collectHits`
- 发现：原内联实现遇 `needle === ''` 时 `indexOf('')` 永远返回 `from`，`from` 不前进 → 主线程死循环。工具层虽已显式拒绝空 `oldText`，抽成公共模块后复用面没有防线。
- 处置：`collectHits` 首行 `if (needle.length === 0) return { count: 0, index: -1, matches: [], needle }`；工具层原拒空逻辑保留。
- 结果：探针「empty needle returns 0 immediately」通过；`tests/self-upgrade/fs-replace-empty-oldtext.test.ts` 3/3 绿。

### P2-2 `rate-limit` 注释与签名不符

- 位置：`server/src/middlewares/rate-limit.ts`
- 发现：`takeSlot(key): void`，注释却写 “returns false if the budget is now exceeded”，误导调用方以为返回值可判超限。
- 处置：注释改为「记录一次命中；是否超限由调用方用 `currentCount()` 判定（本方法保持 void，避免双真相）」。
- 结果：文档与实现一致，行为零变化。

### P2-3 `fs-write` 每次调用动态 import `stat`

- 位置：`server/src/tools/builtin/fs-write.tool.ts`（create/overwrite/append 与 replace 两支）
- 发现：`const { stat } = await import('node:fs/promises')` 出现 2 次，每次工具调用重复模块解析，且与文件顶部静态导入风格不一致。
- 处置：改为静态导入 `stat`，两处直接 `const size = (await stat(jail.absolutePath)).size`。
- 结果：行为不变，调用路径少一次动态加载；相关 fs 用例全绿。

### P2-4（附带）`delete` 分支冗余 `existsSync` 判断

- 位置：`server/src/tools/builtin/fs-write.tool.ts` delete 分支
- 发现：`rm(path, { recursive: recursive && existsSync(path) })` 的 `existsSync` 只影响 `recursive` 标志；路径不存在时 `rm` 同样抛 ENOENT，判断无实际保护，且有 TOCTOU 味道。
- 处置：简化为 `rm(path, { recursive })`。
- 结果：语义不变；`fs-write-purge`、`fs-delete-dir-requires-recursive` 用例绿。

---

## 遗留项（本轮未改，需人处理 / 后续排期）

1. **`file-size-baseline.json` 红灯（非本轮引入）**
   - `server/src/utils/ssrf-guard.ts` 已缩到 300 行（≤ 上限 300），但仍挂在豁免清单（ceiling 301）；`tests/self-upgrade/file-size-ratchet.test.ts` 的「清单里不得混进已达标文件」失败（整文件 1/33）。
   - 按 AGENTS：改这份清单需 `attribution=human` 并重锚 `.self-upgrade/baseline.json`，本轮未代改。
   - 注：`check:file-size` 本身通过，并提示「可出清单」。

2. **`server/.env` 配置漂移**
   - `DEEP_ASSESSOR_BASE_URL=http://127.0.0.1:3425/v1` 与源码默认 `http://1.92.150.5:8787/v1` 不一致；`node scripts/check-eval-config.mjs` 退出码 1。
   - 属环境项，需运维确认本地代理是否为有意配置，并对齐源码/`.env` 单一事实源。

3. **`http-request` 兜底 errno 表**
   - 请求头非法名/值已被正确归类为 `invalid_args`（`ERR_INVALID_HTTP_TOKEN` / `ERR_HTTP_INVALID_HEADER_VALUE` / `ERR_INVALID_CHAR`）。
   - 但兜底 `catch` 仍把其余未知 `TypeError` 统一归为 `network + retryable=true`；`ERR_UNESCAPED_CHARACTERS` 等入参错误会被误判成可重试网络错。建议补一张显式 invalid-args errno 表后再归类。

4. **`approval-secret` Windows ACL**
   - `writeFileSync(..., { mode: 0o600 })` 在 Windows 上不生效；只有桌面端 `desktop/main.cjs` 显式收紧 ACL。Web/自托管 Windows 路径仍是继承 ACL。
   - 建议启动时用 `icacls` 收紧，或在部署文档中明示该边界。

---

## 验证记录（实跑）

| 项 | 结果 |
| --- | --- |
| server `tsc --noEmit` | 0 error |
| client `tsc --noEmit` | 0 error |
| `check:file-size` | PASS：943/943，0 越线 |
| C1 元数据闸 `check-task-metadata` | PASS：100/100 覆盖 |
| 可执行对抗探针（replace / SSRF IPv6 / wire 名不变式） | 18/18 通过 |
| server 定向用例 | 203 passed / 3 skipped（fs、沙箱、SSRF、tool-forge、sys-exec、错误壳等） |
| client 定向用例 | 35 passed（api-http、审批副作用、异步竞态、布局态、Markdown XSS） |

UNEXEC（未跑，不折算为通过）：

- `cd server && npm run test:acceptance`（本运行态无法调 npm/npx 全量跑）
- `cd client && npm test` 全量 57 文件
- `bash scripts/e2e.sh` / Playwright
- `check:suite-floor`（krsi.exe 不可得）、`check:runtime-view`（视图未部署）
- 工具清单契约脚本（根目录缺 `p-limit` 依赖）

测试目的 / 运行方式 / 预期结果全表见：`docs/agent/RSI-REVIEW-TEST-NOTES-2026-12-10.md`。

---

## 本轮变更文件

- 新增：`server/src/tools/builtin/fs-replace-scan.ts`
- 修改：`server/src/tools/builtin/fs-write.tool.ts`
- 修改：`server/src/services/tools/sandbox-permission.service.ts`
- 修改：`server/src/utils/ssrf-guard.ts`
- 修改：`server/src/middlewares/rate-limit.ts`
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe.ts`、`tmp/rsi-probe.mjs`（可删除）

采纳边界：`src/tools/`、`src/utils/` 属 D1 自动采纳面；`src/services/tools/` 不属 D1，合并时需人工 promote。
---

## 断点续跑复核（2026-12-11）

> 载入点：本文件 P0/P1/P2 与遗留项已完整落盘；本轮从该断点续跑，只做源码核对与实跑复核，不重复改动、不改 `tests/`。
> 结论：第七轮交付的修复点均在库且回归通过；本轮未发现新的 P0/P1。

### 复核证据（实跑）

| 项 | 结果 |
| --- | --- |
| server `tsc --noEmit` | PASS（0 error） |
| client `tsc --noEmit` | PASS（0 error） |
| `check:file-size`（cwd=server） | PASS：961/961，0 越线 |
| `check-task-metadata` | PASS：100/100 覆盖 |
| `tests/self-upgrade/fs-replace-empty-oldtext.test.ts` | PASS 3/3 |
| `tests/self-upgrade/fs-write-replace.test.ts` | PASS 8/8 |
| `tests/ssrf-guard.test.ts` | PASS 11/11 |
| `tests/call-resolver-live-exempt.test.ts` | PASS 1/1 |
| `tests/sandbox-probe.test.ts` | PASS 7/7 |
| `tests/sandbox-attack.test.ts` | PASS 5/5 |
| `tests/rate-limit.test.ts` | PASS 6/6 |
| `tests/self-upgrade/http-invalid-header-kind.test.ts` | PASS 6/6 |
| `tests/self-upgrade/json-repair-truncated-trailing-comma.test.ts` | PASS 4/4 |
| `tests/self-upgrade/tool-name-truncate-trailing-underscore.test.ts` | PASS 5/5 |
| `tests/self-upgrade/sandbox-probe-creates-missing-root.test.ts` | PASS 5/5 |
| `tests/self-upgrade/kill-process-tree-async-return.test.ts` | PASS 5/5 |
| 一次性探针（json-repair / tool-name / sandbox-probe / kill-process） | PASS 4/4（`reachedBehavior=true`） |

### 遗留项复核

1. **`file-size-baseline.json`**：仍保留 `http-request.tool.ts`（285 行）与 `ssrf-guard.ts`（300 行）两条已达标的豁免；`check:file-size` 仅提示「可出清单」，不报错。按 AGENTS，改这份人工清单需 `attribution=human` 并重锚 `.self-upgrade/baseline.json`，本轮未代改。
2. **`server/.env` 配置漂移**：`DEEP_ASSESSOR_BASE_URL=http://127.0.0.1:3425/v1`（本机 Magpie 网关）与 `check:config` 的源码基线 `http://1.92.150.5:8787/v1` 仍不一致（`node scripts/check-eval-config.mjs` exit 1）；属环境项，需人确认，不擅自改本地网关。
3. **`http-request` 兜底 errno 表**：已由后续版本收敛到 `server/src/tools/builtin/http-request.classify.ts`；非法头/`ERR_UNESCAPED_CHARACTERS` 等入参错误归 `invalid_args`，不标 `retryable=true`。`tests/self-upgrade/http-invalid-header-kind.test.ts` 6/6 PASS。
4. **`approval-secret` Windows ACL**：`chmodSync(0o600)` 在 Windows 仍不管理 ACL，Web/自托管路径仍继承目录 ACL；桌面端以外的 `icacls` 收紧未实现，保留为部署边界建议。
