# RSI 全量质量与逻辑审查日志 NEW9

> 会话目标：以 RSI 自我递归对抗模式对全栈代码做分阶段审查 → 精炼重构 → 测试运行备注。
> 契约：`docs/agent/spec.md`；操作约定：`AGENTS.md`；手册：`docs/agent/CODELENS-MANUAL.md`(v2.75.0)。
> 分域规则：D4(tests/krsi/rsi/scripts/self-upgrade) 只报不改；D3 需人批；D2 首次需人；
> D1(`server/src/tools/`、`server/src/utils/`、`client/src/components/`) 可自动采纳（≤6 文件）。

## 阶段 0 · 基线侦查（2026-12-07）

- 仓库结构：server(src/{app,runtime,controllers,services,tools,utils,validators,repositories,routes,providers,config,types}) + client + docs + scripts + tests + self-upgrade。
- 体量信号：`services/agent/agent-loop.service.ts` 75.7KB（单文件最大热点）；`tools/builtin/sys-exec.policy.ts` 26.4KB；`runtime.ts` 28.7KB。
- 手册已知缺口：P1-3（`rsi-tick` 以 candidates 文件数报 14，实际待采纳 0）；mutation-probe 要求靶子 git-clean，未提交即 SKIP（自证链会被静默降级）。
- 审查纪律：单阶段读文件 ≤12；每阶段结论先落盘再进入下一阶段。## 阶段 1 · `server/src/utils/`（15 文件，读 12）

方法：逐文件读 + 纯函数探针（不进 vitest，直接 node --experimental-strip-types 跑真实实现）。

| 编号 | 结论 | 证据 |
|---|---|---|
| U0 | 基线：`tsc --noEmit` 0 错误 | type_check(server) → total 0 |
| U1 | `sandbox-probe` 不变式成立：根不存在返回 false 且不凭空建目录 | 读 src 63–67 行 + tests/sandbox-probe.test.ts 13 条命中 |
| U2 | `tool-name` 边界不变式成立：cap 后二次修剪，`a.b-` 不会留 `a_b-` | 读 47–70 行 |
| U3 | `json-repair` 18/18 不变量通过（尾随逗号/截断逗号/单引号/键引号） | 探针：4 文档 × 5 变异 = 20 例，18 有效，bad 0（另 2 例是我的变异把逗号写进了字符串内部，属语义变更，不算缺陷） |
| U4 | `regex-safety` 闸只拦嵌套无界量词，`{,3}` 按保守判为无界 | 读 29–33 行，刻意保守，非缺陷 |
| U5 | `ssrf-guard` 五重判定（协议/凭据/逐 A 记录/连已验 IP/逐跳）齐全 | 读 1–175 行 |
| U6 | **可读性债（非缺陷）**：`hmac.verifyApprovalToken` 圈复杂度 11、`json-repair` 15/17、`fixTrailingCommas` 17 | code.review(utils) 34 条中仅 4 条属此 |
| U7 | code.review 的 3 条「阻塞·硬编码敏感路径」是**误报**：命中的是密钥文件名常量 `approval-secret.key`，不是密钥值 | 读 approval-secret.ts 4/10/34 行 |

结论：utils 域无新增可复现缺陷；该域已被前几轮 RSI 收敛得较彻底，剩下的多是风格/复杂度项。

## 阶段 2 · `server/src/tools/builtin/`（52 项，读 11）

| 编号 | 严重度 | 结论 | 证据 |
|---|---|---|---|
| **T1** | **重要（已复现）** | `json.format` 的 `sort-keys` 模式**吞掉 `__proto__` 键**：`sortKeysDeep` 用 `{}` 接收并 `sorted[key] = …`，命中原型 setter → 键丢失、对象原型被改写。输入 `{"__proto__":{"polluted":1},"b":2,"a":1}` 输出只有 `a`/`b`，且 `repaired:false`（静默数据丢失，`ok:true`） | 实跑 handler：`{"ok":true,...,"output":"{\n  \"a\": 1,\n  \"b\": 2\n}"}`；同缺陷类在 `utils/digest.ts:51-55` **已修**（`Object.create(null)` + 注释），此处漏改 |
| T2 | 通过 | `text.diff` 往返/分段头不变量成立 | 探针 300 组随机行序列：重建 left/right 全等 + hunk 计数 `bad 0` |
| T3 | 通过 | `glob` 语义与「不支持语法必须拒绝」闸成立 | `[d-l]*`/`{a,b}.ts`/`''` 拒绝，`*.ts`/`**/*.ts`/`a[1].txt` 放行；见 glob.ts 103–117 自带备注 |
| T4 | 通过 | `fs.read` 的 UTF-8 尾字节修剪 `need > back+1` 判定正确（1–3 字节残留均覆盖） | 读 54–62 行 |
| T5 | 建议 | `fs.glob` 的 `maxResults` 是「遍历序前 N 再排序」，而回执写「返回前 N 个」→ 与「按路径排序」的契约有语义偏差；total>max 时返回集合随 FS 遍历序变化 | 读 fs-glob.tool.ts 122–141 行 |
| T6 | 建议 | `calc.evaluate` 的 `-2^2` 按 `(-2)^2=4` 求值（数学惯例为 -4）、`%` 取 JS 余数（`-3%2=-1`）；属契约未定义，建议在 description 里显式写明 | 读 expression-parser grammar 8–10 行 + FUNCTIONS |
| T7 | 通过 | 复杂度热点集中在入口 handler（fs.read 62、http.request 48、fs.write 42），非新缺陷 | code.review(tools) 26 条全为圈复杂度 |## 阶段 3 · `middlewares/` `controllers/` `routes/`（读 14 个文件）

| 编号 | 严重度 | 结论 | 证据 |
|---|---|---|---|
| **C1** | **阻塞（跨栈，已复现）** | `DELETE /api/v1/sessions/:id` 正常回执 **204 No Content**；客户端 `send()` 无条件 `res.json()` → 空体抛 `SyntaxError`。`serverSessionStore.removeOnServer` 在 `await deleteSession(...)` 处中断，**第 174 行起的本地退场一行都不执行** → 服务端已删、UI 仍显示，刷新才消失 | sessions.controller.ts:278 `res.status(204).end()`；api-sessions.ts:50；serverSessionStore.ts:171-188 |
| **C2** | **重要（跨平台/证据链）** | `rsi-verify.controller` 用 `spawn('npm'/'npx'/'bash')` 且未设 `shell`：Windows 上 `npm`/`npx` 是 `.cmd` 垫片，`spawn` 不解析 → `ENOENT`。同仓库 `scheduler.service.ts:101` 与 `agent-verify.tool.ts:80` 都已按平台处理，此处是唯一漏网。更关键：`ENOENT`/`TIMEOUT` 被编码成 `exitCode=-1` → `regression=true, score=0`，**「没跑成」与「跑挂了」不可区分**，污染 r→Update 证据链 | 读 rsi-verify.controller.ts 53-151 行 |
| C2b | 重要 | 同文件超时只 `child.kill('SIGKILL')` 直接子进程；`npm → vitest` 孙进程成孤儿（`process-tree.ts` 已有回收能力却未复用） | 读 58-61 行；process-tree.ts:96 起 |
| C3 | 通过 | 管理面鉴权覆盖：checkpoints / mcp / plugins / sandbox-grants / sandbox-permissions / rsi-apply(含 verify、push 令牌 fail-closed) 均挂 `managementGuard` | 命中 12 处，逐一核对挂载点 |
| C4 | 通过 | 限流：默认 `TRUST_PROXY=''` → `req.ip` 取 socket 地址，不可用 XFF 伪造；429 带 `Retry-After`/`X-RateLimit-*`；淘汰是「先清过期、再踢最旧一条」，不再整表 clear（AUDIT-022 已修） | env.ts:58/392；rate-limit.ts:63-135 |
| C5 | 建议（架构） | 「证据链」仍有三处静默降级面：① `mutation-probe.mjs` 靶子非 git-clean 即 SKIP（手册自述）；② `rsi-tick` 用 `candidates/*.spec.json` 文件数报「待采纳 14」，实际 0（P1-3）；③ 本阶段 C2 —— 验证失败与验证未执行同形 | 手册 7.3/7.5 条 + C2 |
| C6 | 通过 | 全局异常网：`uncaughtException`/`unhandledRejection` 不退出但落 `fatal-stats` 并由 health 暴露（避免「带毒运行却全绿」） | app.ts:36-49；fatal-stats.ts |
| C7 | 通过 | body 解析：256KB 上限与 zod 32000 字符契约对齐；`entity.too.large`/`entity.parse.failed` 都翻译成统一 JSON 错误壳 | error-handler.ts:45-68 |

## 阶段 4 · `client/src`（读 6 个文件）

| 编号 | 严重度 | 结论 | 证据 |
|---|---|---|---|
| C1' | 阻塞 | 同 C1（客户端侧根因与影响） | 见阶段 3 |
| Q1 | 通过 | SSE 解析：先归并 `\r\n` 再按 `\n\n` 分帧（跨 chunk 的 `\r|\n` 边界也覆盖）、多行 `data:` 按规范以 `\n` 拼接、未知事件忽略、流尾残留帧尽力解析 | stream.ts:104-118/220-234 |
| Q2 | 通过 | `redactSecrets` 递归覆盖数组/对象，且密钥字段**整值**替换（含对象/数字形态），响应回显不泄 key | api-http.ts:54-71 |
| Q3 | 通过 | 统一 60s `AbortSignal.timeout`，不存在「挂起请求永久等待」 | api-http.ts:95-112 |
| Q4 | 建议 | `stream.ts` 的 `TextDecoder` 结尾未 `flush`：连接在**半个多字节字符**处断开时，残留字节被静默丢弃（不影响正常帧，只在截断流上丢最后一个字符） | stream.ts:225/233 |
| Q5 | 建议 | `send`/`get` 的类型参数常被省略（`send('/agent/abort', …)` 推断为 `unknown`），调用方拿不到形状约束；建议补 `<void>`/显式返回类型 | api-sessions.ts:50、api-tools.ts 等 |

## 阶段 5 · 精炼重构（已落盘）与验证

| 改动 | 文件 | 归属域 | 内容 |
|---|---|---|---|
| R1 | `server/src/tools/builtin/json-format.tool.ts` | **D1**（可自动采纳） | `sortKeysDeep` 改用 `Object.create(null)` 接收 → `__proto__` 键保真、不再改原型；并在文件尾补「测试运行备注」（目的/运行方式/预期） |
| R2 | `client/src/services/api-http.ts` | D2 首次（本次由用户显式授权重构，需在账本记 human） | 新增 `readJsonBody`：204/205 与空体 → `undefined`；200+非法 JSON 仍抛错。文件尾补「测试运行备注」 |

验证（全部实跑，未跑的不写）：
- `type.check(server)` → **0 错误**；`type.check(client)` → **0 错误**（改动后各跑一次）。
- `test.run(tests/tools/json-format.smoke.test.ts)` → **1/1**。
- `test.run(tests/behavior-pure.test.ts)` → **3/3**；`test.run(tests/self-upgrade/json-pointer-array-index.test.ts)` → **7/7**。
- `test.run(client tests/api-http-guard.test.ts)` → **4/4**。
- 动态探针 R1：输入 `{"__proto__":{"polluted":1},"b":2,"a":1}` → 输出含 `__proto__`，`( {} ).polluted === undefined`。
- 动态探针 R2：204 → `resolve(undefined)`；200 空体 → `resolve(undefined)`；200 非法 JSON → **仍抛 SyntaxError**（边界没被顺手放宽）。

未改动（有意留在「待批」）：
- **C2/C2b**：`controllers/` 属 D2，且改 `regression` 语义会动到 Minis 回传契约 → 需人批。补丁见本文件末尾。
- **C5**：`scripts/`、`tests/` 属 D4，永不由 Agent 自动采纳。
- T5/T6/Q4：行为契约未定义，改语义需先定契约（建议级，不属缺陷修复）。

## 待批补丁（C2，勿自动应用）

```ts
// controllers/rsi-verify.controller.ts
function runCommand(cmd: string, args: string[], cwd: string, timeoutMs: number) {
  return new Promise<{stdout:string;stderr:string;exitCode:number;unexec:boolean}>(resolve => {
    const child = spawn(cmd, args, {
      cwd,
      stdio: ['ignore','pipe','pipe'],
      // Windows 上 npm/npx 是 .cmd 垫片，shell:false 不解析 → ENOENT
      shell: process.platform === 'win32',
    });
    const finish = (r) => { clearTimeout(timer); killProcessTree(child.pid); resolve(r); };
    const timer = setTimeout(() => finish({stdout, stderr: stderr + '\n[TIMEOUT]', exitCode: -1, unexec: true}), timeoutMs);
    child.on('error', e => finish({stdout, stderr: stderr + '\n' + e.message, exitCode: -1, unexec: true}));
    child.on('close', code => finish({stdout, stderr, exitCode: code ?? 0, unexec: false}));
  });
}
// SuiteResult 增 `status: 'ok' | 'unexec'`；ENOENT/TIMEOUT 记 unexec，
// regression 只在 status==='ok' 时为 true；Minis 侧需同步接受新字段。
```## 阶段 6 · 闸门实跑记录（诚实口径）

| 闸门 | 结果 | 说明 |
|---|---|---|
| `type_check(server)` | **绿**（0 错误） | 改动后 |
| `type_check(client)` | **绿**（0 错误） | 改动后 |
| `agent_verify(server, typecheck)` | **绿** | — |
| `agent_verify(server, test)` | **红（聚合码）** | 只回「test 未通过」，无逐文件输出 |
| 根因隔离 | `node scripts/run-krsi-conformance.mjs` → **exit 2**，stderr：`[krsi] 找不到 Go：请把 <GOROOT>/bin 加入 PATH，或设置 GO_BIN=...` | `test = vitest run && npm run test:krsi`；Go 工具链不在本机 → 聚合必红。**与本次改动域无关**（未触碰 judge/krsi/rsi） |
| vitest 全量 | **UNEXEC** | 运行时策略禁止 `npx vitest run`/`npm test` 全量（防撞工具超时）；替代为定点套件 |
| 定点套件 | 6 套 **34 passed + 3 skipped, 0 failed** | json-format.smoke 1/1、behavior-pure 3/3、json-pointer 7/7、tools-selftest 10/10、capability-registry 16/16、sys-exec 37/40(skip 3) |
| client 全量 | **UNEXEC** | 只跑 `tests/api-http-guard.test.ts` 4/4 + 动态探针 3/3 |

口径：**「没跑」不写成「通过」**；krsi 的 UNEXEC 是环境缺 Go，不是判据失败。
建议人侧执行 `cd server && npm run test:acceptance`（装 Go 后）与 `cd client && npm test` 取逐文件输出。