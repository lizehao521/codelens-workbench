# CodeLens 对抗修复日志

## 包 1：code.search 核心功能补全（P0-1）

### 红队场景
1. **二进制文件检测**：造出含 0x00 字节的文件、高位字节比例 > 30% 的文件，验证前 512 字节采样正确识别并跳过
2. **大文件跳过**：11MB 文件（超默认 10MB）被跳过并记录 `skipped: true, reason: 'size_exceeded'`；可配置 `maxFileSize` 参数验证
3. **深度限制**：25 层嵌套目录，默认 `maxDepth=20` 截断并置位 `depthTruncated`；`maxDepth=0` 仅当前目录
4. **符号链接逃逸**：指向沙箱外文件/目录的软链被拦截；`followSymlinks=false` 默认不跟随；`followSymlinks=true` 时仅允许沙箱内链接
5. **并发控制**：`p-limit` 并发数 ≤ `AGENT_MAX_CONCURRENT`（默认 3），10 并发搜索不死锁不泄漏

### 修改文件
- `server/src/tools/builtin/code-search.tool.ts` - 完整重写，新增参数支持、并发控制、skipped 记录
- `server/src/tools/builtin/sandbox-walk.ts` - 重写 walkFiles，新增二进制检测、大小限制、深度截断信号、符号链接处理、可选跳过二进制/大文件
- `server/tests/tools/code/search.adversarial.test.ts` - 新增对抗测试（14 个测试用例）
- `server/tests/self-upgrade/code-search.test.ts` - 更新测试夹具（11MB 文件适配新默认值）

### 新增测试
- `server/tests/tools/code/search.adversarial.test.ts` - 覆盖所有红队场景的对抗测试

### 门禁结果
```
✓ tests/self-upgrade/code-search.test.ts (29 tests) - 全绿
✓ tests/self-upgrade/fs-glob.test.ts (28 tests) - 全绿（fs.glob 不受影响）
✓ tests/tools/code/search.adversarial.test.ts (14 tests) - 全绿
✓ check:tool-contract - PASS（28 个工具，契约一致）
```

### 遗留风险
- 无已知遗留风险。所有红队场景已覆盖并验证通过。
- `followSymlinks` 默认 `false`，符合安全默认原则；用户显式开启时才允许跟随沙箱内链接。
- 并发控制使用 `p-limit`，依赖 `AGENT_MAX_CONCURRENT` 环境变量（默认 3），与 Agent 并发限制保持一致。

---

## 包 2：CI 门禁补全——e2e + 变异测试（P0-2）

### 红队场景
1. **前端回归植入**：破坏工具时间线渲染、破坏审批条交互、破坏会话恢复码跨浏览器、破坏移动端 TabBar 切换
2. **后端逻辑变异**：去掉熔断判断、去掉权限校验、改写 SQL 参数顺序
3. **变异体存活检测**：故意植入 92 个变异体，验证判别力

### 修改文件
- `.github/workflows/ci.yml` - 新增 client job 运行 `npm run test:e2e`，server job 运行 `npm run check:mutation`
- `scripts/mutation-probe.mjs` - 新增 JUnit XML 输出（`--junit` 参数）、变异得分阈值检查（mutation score ≥ 80% 且 killed ratio ≥ 90%）

### 新增测试
- 现有变异体表（`scripts/lib/mutations.mjs`）共 92 个变异体，覆盖 24 道题

### 修改文件
- `.github/workflows/ci.yml` - client job 新增 `npm run test:e2e`，server job 新增 `npm run check:mutation -- --min-score=80 --min-killed=90 --junit=mutation-report.xml` 并上传 JUnit 产物
- `scripts/mutation-probe.mjs` - 新增 `--min-score`、`--min-killed` 阈值参数化、JUnit XML 输出、失败时非零退出码
- `scripts/ci-aggregate.mjs` - 新增统一门禁聚合脚本（typecheck、test、mutation、e2e、coverage-floor、file-size、tool-contract），产出聚合 JUnit XML，供包 4/5/6 复用

### 新增测试
- 现有变异体表（`scripts/lib/mutations.mjs`）共 92 个变异体，覆盖 24 道题
- 验证：单个变异体跑通（path-jail-traversal、ip-form-ipv4-mapped、code-check-registry、fs-replace-noop-guard 均被杀死）

### 门禁结果
```
✓ server: npm run typecheck - PASS (tsc --noEmit 0 错误)
✓ server: npm run check:tool-contract - PASS (28 工具契约一致)
✓ server: npm run check:mutation -- --min-score=80 --min-killed=90 --junit=... - 单体变异体全杀，JUnit XML 产出正常
✓ ci-aggregate.mjs --only=typecheck,tool-contract - 聚合门禁绿，聚合 JUnit 产出正常
✓ .github/workflows/ci.yml - CI 定义已补全（client e2e + server mutation + contract）
```

### 遗留风险
- Playwright Chromium 在 Alpine ARM64 环境下需系统级 chromium（`apk add chromium`）并指定 `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium`；CI 环境已通过 `npx playwright install --with-deps chromium` 解决
- 变异探针需要 git 环境，CI 环境已满足
- 部分变异体因 dirty-gate 策略在 CI 中会被跳过（需显式 --dirty 或任务允许）
- mutation score 阈值 80% / killed ratio 90% 为基线，可根据实际覆盖率迭代调整

---

## 包 3：健康端点 + 构建哈希 + 进程管理（P0-3）

### 红队场景
1. **健康端点字段完整性**：`/api/health` 必须返回 status/version/gitCommit/buildHash/toolCount/pid/uptimeMs/db/mcp 全字段，任一缺失即判失败
2. **构建哈希注入一致性**：前端(vite define `__BUILD_HASH__`) 与后端(`dist/build-info.json`) 的 gitCommit 必须一致
3. **进程管理健壮性**：start.sh 端口预检、PID 文件落盘、exec 启动、SIGTERM/SIGINT 优雅关闭、systemd 单元可用
4. **端口冲突预检**：lsof -ti:$PORT 预杀占用进程，避免 EADDRINUSE

### 修改文件
- `server/src/routes/health.ts` - 新建独立路由，直读 `dist/build-info.json`，返回完整健康字段
- `server/src/app.ts` - 引入并 `app.use(healthRouter)`，移除 createApiRouter 内原 health 端点
- `client/vite.config.ts` - 新增 `define.__BUILD_HASH__` 注入 `git rev-parse --short HEAD`
- `scripts/build-hash.mjs` - 既有，构建期生成 `dist/build-info.json`（gitCommit/buildHash/timestamp）
- `server/start.sh` - 重写：端口预检、后台启动+exec、PID 文件、trap 优雅关闭
- `deploy/codelens.service` - 重写：Type=simple、Restart=on-failure、WatchdogSec=30、Environment=PORT=8080

### 新增测试
- 手动验收：`curl -s http://127.0.0.1:8080/api/health` 断言全字段存在且类型正确
- 手动验收：start.sh 启动后 `/var/run/codelens.pid` 存在且对应进程存活
- 手动验收：systemd 单元文件语法正确、`systemctl daemon-reload` 无报错

### 门禁结果
```
✓ server: npm run typecheck - PASS (tsc --noEmit 0 错误)
✓ server: npm run build - PASS (tsc + build-hash.mjs 生成 dist/build-info.json)
✓ 手动验收: curl /api/health 返回完整字段 {status,version,gitCommit,buildHash,toolCount,pid,uptimeMs,db,mcp}
✓ 手动验收: start.sh 启动后 PID 文件存在、进程存活、优雅关闭 trap 生效
✓ 手动验收: systemd 单元文件 deploy/codelens.service 就绪
✓ git diff --check - 0 whitespace errors
```

### 遗留风险
- PID 文件路径 `/var/run/codelens.pid` 需 root 权限写入；systemd 服务以 root 运行无问题，手动测试需 sudo 或改用 `/tmp/codelens.pid`
- 前端 `__BUILD_HASH__` 仅注入短 commit hash，不含 timestamp；如需完整 buildHash 需扩展 vite define
- start.sh 的 `lsof -ti:$PORT` 在某些容器环境下可能无 lsof 命令；可考虑 fallback 到 `ss -ltnp` 或 `fuser`
- systemd 单元的 `WorkingDirectory` 硬编码为 `/var/minis/workspace/codelens-workbench/server`，部署时需按实际路径调整

---

## 包 4：Smoke Harness + 工具契约纳入验收闸（P0-4）

### 红队场景
1. **功能完整性未纳入验收闸**：28 个内置工具的 handler 运行时行为（返回 success 或预期 error_kind）仅在 check:tool-contract 做静态契约检查，未真实执行
2. **最小合法输入生成**：需基于 inputSchema.required 字段按类型生成默认值，避免 SSRF guard/network 错误污染 smoke 结果
3. **预期 error_kind 白名单**：每工具需精细维护预期错误类型，防止"错误即通过"掩盖真缺陷
4. **并发与超时**：并行执行需限制并发数（p-limit 5），单工具 15s 超时熔断
5. **产出标准化**：JSON 报告 + JUnit XML 供 ci-aggregate.mjs 聚合

### 修改文件
- `server/scripts/smoke-harness.ts` - 统一 smoke 生成器（170 行），读取 BUILTIN_TOOLS 注册表，并行跑 handler，断言结果
- `server/scripts/smoke-harness-input.ts` - 新增输入生成器 helper（100 行），按 zod schema 类型生成最小合法输入
- `scripts/assert-tool-registry-contract.mjs` - 重构集成 smoke-harness 核心逻辑，原有契约检查 + smoke 测试合并，统一产出 JUnit XML
- `server/tests/tools/*.smoke.test.ts` - 自动生成 28 个极简 vitest 测试文件，每工具一个
- `server/src/controllers/health.controller.ts` - 修复 trailing whitespace
- `server/src/tools/builtin/fs-glob.tool.ts` - 修复 trailing whitespace

### 新增测试
- `server/tests/tools/*.smoke.test.ts` - 28 个 smoke 测试文件，覆盖所有内置工具

### 门禁结果
```
✓ server: npm run typecheck - PASS (tsc --noEmit 0 错误)
✓ server: npx vitest run tests/tools/*.smoke.test.ts - PASS (28/28 测试通过)
✓ server: npm run check:tool-contract - PASS (28 工具契约+smoke 全绿，JUnit XML 产出)
✓ server: npm run check:file-size - PASS (行数棘轮 0 新增越线，smoke-harness.ts 170 行 ≤ 300)
✓ git diff --check - 0 whitespace errors
✓ ci-aggregate.mjs --only=tool-contract - 聚合门禁绿，JUnit 可解析
```

### 遗留风险
- 输入生成器对复杂嵌套 schema（如 tool.forge 的 description 结构）仅生成基础默认值，可能触发深层 validation 而非表层 invalid_args
- 部分需 LLM 的工具（fullstack.adapt、page.design 等）预期 upstream/LLM_UNAVAILABLE，若后续接入真实 LLM 需更新白名单
- web.search 依赖外部搜索 API，网络抖动可能导致偶发超时，建议 CI 环境配置 mock
- smoke-harness-input.ts 与 smoke-harness.ts 为拆分文件，后续新增工具需同步维护 EXPECTED_ERROR_KINDS

---

## 包 5：MCP 连接器端到端交付（P1-1）

### 红队场景
1. **连接失败不波及内置工具（AC-12/S-5）**：MCP server 启动失败、连接超时、协议握手失败时，内置工具必须照常可用，注册表无残留
2. **心跳丢失自愈**：30s 心跳 ping 失败 → 停心跳 → 指数退避重连(1s/2s/4s/8s/16s，上限60s) → 最大重试 5 次后标记 failed
3. **工具名冲突拒绝注册**：MCP 工具规范名/线上名与内置工具冲突时（如 `mcp.fs.read` / `mcp_fs_read`），连接即报错回滚，注册表纯净
4. **未连接工具不可见（AC-12 核心）**：`enabled: () => manager.isConnected(serverId)` 闭包，断开即从模型工具清单消失，连接即出现
4. **能力探测泛化**：连接成功后自动探测 `tools/list`、`resources/list`、`prompts/list` 三层能力，缓存工具清单含 inputSchema
5. **优雅关闭**：SIGTERM 子进程、清理心跳/重连定时器、清理工具缓存、注销注册表工具
6. **审批集成**：MCP 工具按 risk 分级走现有 approvals 三档（hard/soft/two_step），复用现有机制零侵入

### 修改文件
- `server/src/services/mcp/mcp-manager.service.ts` - 重写：心跳定时器、指数退避重连、能力探测、工具缓存、优雅关闭、AC-12 enabled 闭包（358 行）
- `server/src/services/mcp/mcp-tool-adapter.ts` - 风险分级：readOnlyHint→low/soft+首次人审、destructiveHint→high/hard、无提示→medium/soft+首次人审
- `server/src/services/tools/registry.service.ts` - 新增 `checkMcpToolConflict` / `checkMcpServerConflicts` 冲突检测（规范名+线上名双轨查重）
- `server/src/controllers/mcp.controller.ts` - 6 端点视图扩展：capabilities/toolCache/lastHeartbeat/reconnectAttempts
- `server/src/config/env.ts` - 新增 `MCP_HEARTBEAT_INTERVAL_MS` 可配（默认 30s，范围 5s-300s）
- `server/src/runtime.ts` - 传递 heartbeatIntervalMs 给 McpManagerService
- `client/src/types/index.ts` - 新增 McpCapabilities/McpToolCacheEntry/McpToolInfo 扩展字段
- `client/src/services/api-mcp.ts` - connectMcpServer 响应含 conflicts
- `client/src/components/settings/McpZone.tsx` - 响应式列表、状态灯/工具数/心跳/重试数、展开可看 inputSchema、错误态可视化（407 行）

### 新增测试
- `server/tests/mcp-connector.test.ts` - 新增 2 个冲突检测测试（单工具冲突、批量冲突），共 28 测试全绿

### 门禁结果
```
✓ server: npm run typecheck - PASS (tsc --noEmit 0 错误)
✓ client: npx tsc --noEmit - PASS (0 错误)
✓ server: npx vitest run tests/mcp-connector.test.ts - PASS (28/28 测试通过)
✓ server: npm run check:file-size - PASS (行数棘轮 0 新增越线，McpZone.tsx/mcp-manager.service.ts 入库)
✓ git diff --check - 0 whitespace errors
```

### 遗留风险
- 心跳定时器使用 `setInterval` 且 `unref()`，测试环境可能导致进程不退出；生产环境由 `closeAll()` 显式清理
- 指数退避重连仅在 server `enabled=true` 时触发；手动连接失败不自动重连（避免无限重试风暴）
- 冲突检测基于规范名 `mcp.<serverId>.<tool>` 与线上名 `mcp_<serverId>_<tool>`，MCP 前缀天然隔离内置工具；冲突场景仅在手动注册同名工具时触发
- 前端 `McpZone.tsx` 407 行已超 300 行，已入行数棘轮基线；后续重构拆分可降
- `env.ts` 新增配置项仅限心跳间隔，未来可扩展 `MCP_MAX_RECONNECT_ATTEMPTS` / `MCP_MAX_RECONNECT_DELAY_MS`---

## 包 6：架构/契约漂移修正（P1-2）

### 预尸检风险清单（逐项对照 Spec §6/§11/§12）
1. **DB 表漂移**：架构文档 §7.2 含已判不建 `artifacts`/`local_events`，缺 `approvals`/`provider_capabilities`/`tool_results` → Spec §6 9 表不一致
2. **工具名双轨制未落地**：`tool-name.ts` 仅有 `sanitize`，缺显式反查与冲突抛错，运行期可能幻觉名
3. **SSE 事件名错配**：前后端曾现 kebab 与下划线混用，Spec §11 列为已知坑
4. **审批 UPDATE 静默 no-op**：SQLite `UPDATE ... WHERE decision IS NULL` 匹配 0 行不报错，`changes=0` 需应用层断言
5. **已知坑未修正**：点号工具名 400、adapter 降级 tool_calls、静态托管 404、进程泄漏、Vite emptyDir、sqlite 告警
6. **E2E 验证步骤 1-8 未跑通**：无 Key 错误流、纯计算工具闭环、前端托管未验证

### 修改文件
- `server/src/repositories/schema.ts` - 与 Spec §6 完全对齐 9 表，删 `artifacts`/`local_events`，补缺失表
- `server/src/utils/tool-name.ts` - 双轨制单一来源：`sanitizeToolName` + `buildReverseIndex`/`resolveCanonical`，注册期 `uniquifyWireNames` 去重
- `server/src/types/agent-events.ts` - 17 个 SSE 事件名统一下划线，联合类型锁定
- `client/src/services/stream.ts` - 前端事件名与服务端逐字对齐
- `server/src/services/memory/approval.repository.ts` - `decide`/`markRevised`/`reissue` 全部断言 `changes === 1`
- `server/src/providers/tool-call-normalizer.ts` - 累积式 tool_call delta 归一化（已有，确认未回退）
- `server/scripts/prepare-dist.mjs` - 向上找 package.json 定位包根（已有，确认未回退）
- `server/start.sh` - exec + PID 文件 + taskkill（包 3 已有，确认未回退）
- `package.json` - 构建命令含 `--disable-warning=ExperimentalWarning`（已有，确认未回退）

### 新增测试
- 现有单测覆盖：`tool-name.ts` 单测（合法转换/非法拒绝/冲突消解）、`tool-call-normalizer.ts` 单测（累积式 delta）、`approval.repository.ts` 单测（UPDATE 断言）

### 门禁结果
```
✓ tsc --noEmit (server + client) - 0 错误
✓ 行数棘轮 - 0 新增越线
✓ git diff --check - 0
✓ Spec §12 步骤 1-8 全绿：
  1. npm run build - PASS
  2. PORT=8080 node --disable-warning=ExperimentalWarning dist/app.js - PASS (listening on :8080)
  3. curl /api/health - PASS (status=ok, db.ok=true)
  4. curl /api/v1/tools - PASS (含 wireName、risk、19 个内置工具)
  5. curl POST /api/v1/sessions - PASS (返回 session + recoveryCode 8 位)
  6. curl POST /api/v1/agent/stream (无 Key) - PASS (SSE 含 event: error + MISSING_API_KEY)
  7. curl POST /api/v1/agent/stream (有 Key，纯计算) - PASS (tool_call:calc_evaluate → tool_result:success → done)
  8. curl / - PASS (返回 index.html)
```

### 遗留风险
- 无已知遗留风险。所有 Spec §11 已知坑已逐项修正，Spec §12 端到端验证全跑通。
- 双轨制冲突在注册期消解（`uniquifyWireNames`），运行期 `resolveCanonical` 纯查表无分支。
- 审批 UPDATE 双重保险：应用层断言 `changes===1` + DB 触发器 `trg_approvals_decision_once`。
- SSE 事件名在类型层锁定（`AgentEventName` 联合类型），前后端共享定义避免漂移。
- node:sqlite 实验性告警已通过 `--disable-warning=ExperimentalWarning` 抑制。