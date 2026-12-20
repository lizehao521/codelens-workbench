# RSI 全量代码审查日志 · 第 4 轮（RSI-REVIEW-LOG-4）

> 执行模式：Rsi 自我递归对抗审查（本轮定位「收尾 + 补漏 + S-1 实现」）。
> 前序产出：`RSI-REVIEW-LOG.md`（108 行）、`RSI-REVIEW-LOG-2.md`（231 行）、`RSI-REVIEW-LOG-3.md`（128 行）、`RSI-REFACTOR-RESULT.md`、`RSI-TEST-NOTES-2.md`、`RSI-TEST-NOTES-3.md`。
> 本文件只追加，不覆盖前轮。时间：2026-12-09 22:54（会话本地）。
> 纪律：分阶段；单阶段读文件 ≤12；发现即落盘；真 tsc（不用 type_check 代打）。

## 阶段 0：前三轮成果的回归核验（先证没有回归，再谈新发现）

| 核验面 | 实跑命令 | 本轮实测 | 判定 |
|---|---|---|---|
| eval 缺陷夹具 | `eval_run`（12 套件全量） | **129/129（100%）**，hiddenFailures 全 0 | 无回归 ✓ |
| server 类型面 | `cd server && node node_modules/typescript/bin/tsc --noEmit` | exit 0，stdout/stderr 皆空（12.2s） | 无回归 ✓ |
| client 类型面 | `cd client && node node_modules/typescript/bin/tsc --noEmit` | exit 0，空输出（19.8s） | 无回归 ✓ |
| 行数棘轮 | `cd server && node ../scripts/check-file-size.mjs` | **942 文件 / 942 达标 / 0 越线**（存量豁免 91 件） | 无回归 ✓（含本轮新文件） |
| 定向套件 | 见下方 8 套 | 全绿 | 无回归 ✓ |

定向套件明细（`test.run`，root=`server`）：

| 套件 | 结果 |
|---|---|
| `tests/management-guard.test.ts` | 11/11 |
| `tests/code-review/review.service.test.ts` | 5/5 |
| `tests/code-review/adversary.service.test.ts` | 5/5 |
| `tests/ssrf-guard.test.ts` | 11/11 |
| `tests/adapter.test.ts` | 8/8 |
| `tests/upstream-sse-usage.test.ts` | 5/5 |
| `tests/provider-probe.test.ts` | 12/12 |
| `tests/providers-limits.test.ts` | 7/7 |

结论：前三轮落盘的修复（management-guard 渠道令牌、争议并入 issues、ssrf 重定向透传、code-search 二进制判定、行数棘轮压净、eval 12 套件）在运行态**均无回归**。

## 阶段 1：S-1 流式响应 idle 看门狗（本轮实现并落盘）

### 1.1 缺陷定位（为什么必须落在这一层）

- `OpenAICompatibleAdapter.postOnce()` 的 `timeoutPromise` 与 `fetchPromise` 做 `Promise.race`，`UPSTREAM_TIMEOUT_MS`（默认 60s）**只覆盖到「拿到响应头」**。
- 响应头回来之后，`stream()` 直接把 `response.body` 交给 `parseUpstreamSSE()`；其循环 `await reader.read()` **没有任何超时**。
- 后果：上游返回 200 后静默（网关缓冲、半开连接、模型侧卡死、分片丢失）→ 读永久 pending。客户端只收到 15s 一次的 `: ping` 心跳、永远没有内容；服务端 SSE 连接、并发槽位、计费上下文都不释放。这类挂死不会进任何超时统计，是观测盲区。
- **为什么不放在 `SseWriter`（面向客户端写侧）**：写侧 120s 无帧 abort 会误杀合法长任务——工具单次预算可达 120s、`agent.verify` 可达 600s，期间本就没有内容帧。「上游读空闲」才是无歧义的 stalled 信号。此项作为设计取舍记录，防止下一轮反复翻案。

### 1.2 设计要点

1. 新模块 `server/src/providers/stream-idle-watchdog.ts`：`createIdleWatchdog(reader, idleMs = 120_000, onIdle?)`。
   - **每次 read 单独计时**：`Promise.race([reader.read(), timeout])`，每次成功读到 chunk 由 `finally` 清表，下一读重新计时 → 语义是「连续无 chunk」而非「总时长」。
   - `idleMs <= 0` 关闭看门狗（仅诊断用）；`dispose()` 幂等清表。
2. **先 reject 再 abort**：超时回调里 `reject(new IdleAbortError(...))` 先于 `onIdle()`（abort 上游）。顺序颠倒时，abort 会让同一次 `read()` 以 `AbortError` 先结算，超时被伪装成「用户取消」（与 http-invalid-header kind 同型的归因错误）。探针 B 专门钉住 `code=UPSTREAM_TIMEOUT`。
3. **错误面**：`IdleAbortError extends AppError`，code 用既有 `UPSTREAM_TIMEOUT`（HTTP 504）。这样 `parseUpstreamSSE` 既有的 catch（把累计 usage 挂到逃逸错误上）无需改动即可继续工作，客户端拿到的也是稳定的错误码。
4. **abort 真的断开上游**：`stream()` 新建 `idle` AbortController，把 run 级 `signal` 用 `relayAbort` 转发进来，并把 `idle.signal` 传给 `post()`。看门狗 `onIdle` = `relayAbort` → `idle.abort()` → undici 请求体被销毁、TCP 连接释放；`finally` 里摘除监听，避免 run 结束后残留。
5. **兼容性**：`parseUpstreamSSE(body, options?)` 的第二个参数可选（`{ idleTimeoutMs?, onIdle? }`），既有调用方与 `tests/upstream-sse-usage.test.ts` 零改动（5/5 通过）。
6. **计时器 `unref()`**：看门狗不该单独拖住进程退出；副作用是「裸探针会被提前退出」，见阶段 3 的记录项。

### 1.3 精炼后的完整代码（新模块，全文）

```ts
/**
 * 流式响应的 idle 看门狗（S-1）。
 *
 * 背景：`UPSTREAM_TIMEOUT_MS`（默认 60s）只 race 到「拿到响应头」为止；
 * 上游返回 200 之后若半途卡住，`reader.read()` 可以永不 resolve ——
 * 客户端只看到心跳、永无内容，服务端连接与并发槽位都被占死。
 *
 * 语义：对每一次 read 单独计时；连续 `idleMs`（默认 120s）没有 chunk
 * 即触发 onIdle（调用方用它 abort 上游请求，释放连接）并抛 IdleAbortError。
 * 阈值 <= 0 关闭看门狗（仅诊断用）。
 *
 * 测试备注（探针见 RSI-TEST-NOTES-4.md「S-1」节）：
 * - 目的：证明 (a) 有数据时看门狗不误杀；(b) 静默超过阈值会触发一次
 *   onIdle 并 reject IdleAbortError；(c) dispose 之后计时器不再触发；
 *   (d) 经 parseUpstreamSSE 时错误映射为 UPSTREAM_TIMEOUT（504）。
 * - 运行：`cd server && node --import tsx ../.artifacts/probe-idle.mts`
 * - 预期：5/5 PASS（阈值取 30~50ms，避免拖测试时长）。
 */
import { AppError, ErrorCode } from '../utils/errors.js';

export const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 120_000;

/** 看门狗中止：携带阈值，供上层生成可诊断的消息。 */
export class IdleAbortError extends AppError {
  constructor(readonly idleMs: number) {
    super(ErrorCode.UPSTREAM_TIMEOUT, `上游流式响应连续 ${Math.round(idleMs / 1000)}s 未发送任何数据`);
    this.name = 'IdleAbortError';
  }
}

/** 与 WHATWG 读结果同构；不依赖全局 `ReadableStreamReadResult`（tsconfig 未启用 DOM lib）。 */
export type ChunkReadResult = { done: false; value: Uint8Array } | { done: true; value?: Uint8Array };

export interface IdleWatchdog {
  /** 读一次 chunk；静默超过阈值即 reject IdleAbortError。 */
  read(): Promise<ChunkReadResult>;
  /** 停表。正常结束 / 异常 / 关闭路径都必须调用，避免计时器悬挂。 */
  dispose(): void;
}

export function createIdleWatchdog(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  idleMs: number = DEFAULT_STREAM_IDLE_TIMEOUT_MS,
  onIdle?: () => void,
): IdleWatchdog {
  let timer: NodeJS.Timeout | undefined;
  let disposed = false;

  const clear = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };

  return {
    async read(): Promise<ChunkReadResult> {
      if (disposed || idleMs <= 0) return reader.read();
      clear();
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          timer = undefined;
          // 先 reject 再 abort：abort 会让同一次 read 以 AbortError 拒绝，
          // 若顺序颠倒，超时会被伪装成普通取消（与 http-invalid-header 同型）。
          reject(new IdleAbortError(idleMs));
          try {
            onIdle?.();
          } catch {
            /* abort 失败也要照常抛超时 */
          }
        }, idleMs);
        timer.unref();
      });
      try {
        return await Promise.race([reader.read(), timeout]);
      } finally {
        clear();
      }
    },
    dispose(): void {
      disposed = true;
      clear();
    },
  };
}
```

适配器侧改动（`openai-compatible.adapter.ts`，净增 0 行，见 1.4）：

```ts
// import
import { createIdleWatchdog } from './stream-idle-watchdog.js';

// parseUpstreamSSE：新增可选第二参，读循环换成 watchdog.read()
export async function* parseUpstreamSSE(
  body: ReadableStream<Uint8Array>,
  idle?: { idleTimeoutMs?: number; onIdle?: () => void },
): AsyncGenerator<UpstreamEvent> {
  const reader = body.getReader();
  const watchdog = createIdleWatchdog(reader, idle?.idleTimeoutMs, idle?.onIdle);
  // …原逻辑不变…
  } finally {
    watchdog.dispose();
    reader.releaseLock();
  }

// stream()：idle 控制器接线
const idle = new AbortController();
const relayAbort = (): void => idle.abort();
if (signal?.aborted) idle.abort();
else signal?.addEventListener('abort', relayAbort, { once: true });
try {
  // …meta / post（signal 改为 idle.signal）/ onResponseStart…
  yield* parseUpstreamSSE(response.body, { onIdle: relayAbort });
} finally {
  signal?.removeEventListener('abort', relayAbort);
}
```

### 1.4 行数棘轮处置（只许缩不许涨）

- 首跑：`adapter 721 行 —— 比上限 710 多 11 行`（FAIL）。
- 处置：**压缩注释、不抬 ceiling**。分 5 处压掉 11 行（文件头 2、dump 注释 2、message-vs-delta 注释 2、P0-1 注释 2、probe 注释 3），代码语义零变化。
- 终态：`942 文件 / 942 达标 / 0 越线`，adapter 回到 710 行（=上限，净增 0）。
- 附带证据：棘轮输出仍提示 `ssrf-guard.ts 已缩到 297 行（≤300），可从豁免里移除` —— 该项人工补丁见 2.2。

## 阶段 2：前三轮遗留项的收敛方案与补丁说明（不越权落盘）

### 2.1 `change-domain` 正则表收敛方案（D4，需人工 promote）

**现状核实**：
- 域表唯一来源是 `server/src/services/rsi/change-domain.ts:63-135`（`CHANGE_DOMAINS` 73 行，顺序即优先级：D4→D3→D2→D1→D0）。
- 消费方都走函数而非复制表：`server/scripts/author-task.ts:24`、`server/scripts/auto-adopt.ts:29`、`server/scripts/propose-gaps.ts:30` 均 `import { checkDomain }`。
- 用 node 全量扫描 `scripts/` + `server/scripts/` + `server/src/` 的 `^src\/services` / `^client\/src` / `^tests\/` 正则字面量：**只命中 change-domain.ts 自身**（无第二份正则表）。所以「收敛」不是去重，而是**把数据与判定分离、让下游派生而不是手抄**。
- 真实漂移面：`controllers/rsi-apply.controller.ts` 的**字符串前缀白名单**是域表的「更窄镜像」，两者没有任何机器校验同源；未来改域表不会提醒改白名单（写侧静默变宽或变窄）。

**收敛方案（三步，供人工提交）**：
1. 把「域 → 路径规则」数据拆到同目录新文件 `server/src/services/rsi/change-domain.rules.ts`：导出 `DOMAIN_RULES: ReadonlyArray<{ id: ChangeDomainId; prefixes: readonly string[] }>`（用**字符串前缀**表达，D2 的否定条件用 `excludePrefixes` 表达，避免把 lookahead 正则当数据）；`change-domain.ts` 增加 `compileDomainRules()` 把数据编译成 `RegExp[]`，`CHANGE_DOMAINS` 由编译结果生成，`checkDomain`/`resolveDomain` 签名不变。
2. `rsi-apply.controller.ts` 的写白名单改为从 `DOMAIN_RULES` 派生（`pathsFor(['D1','D2'])`），并保留一条构建期/单测断言「派生白名单 ∪ 域表正则命中集合相等」——派生保证同源，断言保留纵深防御（一处写错不静默放行）。
3. 新增 `server/scripts/check-change-domain-drift.mjs`（**scripts/ 归人所有，只能以补丁形式提交**）：读 `DOMAIN_RULES` 对比控制器派生结果与 `docs/` 清单，漂移即红。

**补丁说明**：`change-domain.ts` 当前 370 行 **恰好等于棘轮 ceiling 370**，任何改动必须净缩。拆出 73 行域表 + 新增约 15 行编译函数 → 预计 ~310 行；新文件 ~100 行（≤300 达标）。归属 **D4（判据层）**：必须 `attribution=human`、重锚 `.self-upgrade/baseline.json`，自动迭代不得改（自己给自己发通行证）。**本轮不实施**：与 round 3 结论一致，等人工 promote。

### 2.2 `file-size-baseline.json` 移除 `ssrf-guard` 豁免（补丁）

- 实测 `server/src/utils/ssrf-guard.ts` 已 297 行（≤300），按清单自己的 `_tighten` 约定应移除。
- 补丁（`scripts/file-size-baseline.json`，现第 363-366 行，删除整个条目）：

```diff
-    {
-      "file": "server/src/utils/ssrf-guard.ts",
-      "ceiling": 301
-    },
```

- 预期结果：`行数棘轮：扫到 942 个文件 / 942 达标 / 0 越线（上限 300 行，存量豁免 90 件）`，且「可出清单」不再出现 ssrf-guard。
- 归属：`scripts/` 归人所有（改清单=改尺子），需 `attribution=human` + 重锚基线。本轮只出补丁，不落盘。

### 2.3 `code_review` 对抗模式复测

- 首调参数被拒：`adversarial.disputeThreshold` 必填（文档标默认 20，运行态要求显式给）。按提示补 20 后重试。
- 实跑结果：**HTTP 503** `CodeArts: 临时凭据已过期，续期暂时失败 (APIG.0602)`，上游节点 `127.0.0.1:3425`。
- 结论：与 round 2/3 同源，**上游凭据侧未恢复，非本地缺陷**；本轮只复测一次，不重锤。仍以「人工 + node 静态扫器 + 真 tsc + 定向套件 + eval」四路交叉作为替代证据。

## 阶段 3：本轮新发现与复核

- **[P1｜未修·环境] `code_search` 运行态仍是旧二进制判定 —— round 3 的源码修复没有进入运行实例。**
  证据（本轮实际发生）：扫 `server/src` 时「跳过 247 个文件」，`server/src/config/version.ts`（2795B）等含中文注释的纯源码被判 `reason: binary`；扫 `scripts/` 时 30 个文件跳过 27 个；连 `scripts/file-size-baseline.json`（10517B，UTF-8 JSON）也判 binary，导致无法用该工具检索本轮的棘轮清单（改用 fs_read 才读到）。
  形态与 round 3 修掉的 `sandbox-walk` 旧启发式完全同型（高字节占比 > 30%）。合理推断：`code-search.tool.ts` 的修复已落源码，但运行中的工具实例不是修后构建（`RSI-TEST-NOTES-2.md` 已记录「工具跑的是 server/dist」）。
  处置：需 `cd server && npm run build` + 重启服务后复验（本轮未做，UNEXEC，属环境操作）；若该实例由 harness 而非本仓库 dist 提供，则需在 harness 侧同步同一判定。**在修复生效前，任何「code_search 扫过全量」的自证都要打折**——它对中文注释文件有系统性盲区。
- **[P2｜已修] 上游流式读取无 idle 上限（S-1 根因）**：详见阶段 1；修复后探针 B/D 证明 120s 语义（探针用 30~40ms）与 504 映射成立。
- **[P3｜已修] 新模块首版依赖全局 `ReadableStreamReadResult`，真 tsc 报 TS2304 ×2**：tsconfig 未启用 DOM lib，`undici` 类型只补了 `ReadableStream` 一族的部分名字。改为本地判别联合 `ChunkReadResult`（结构同构），tsc 恢复 exit 0 空输出。
- **[P3｜记录] 看门狗计时器 `unref()` 的测试坑**：裸探针（无其它 ref 句柄）会在 `read()` 仍 pending 时以 exit 0 提前退出，日志只出前两行 —— **看起来像通过**。探针必须自持一个 `setInterval` ref 句柄。本轮首次探针即踩中，已修并在 notes 固化，防止下一轮误判「探针全绿」。
- **复核通过（不是问题）**：`IdleAbortError` 与既有 `postOnce` 的 timeout 错误码同用 `UPSTREAM_TIMEOUT`，不新增错误码（客户端映射零变化）；`partialUsage` 挂载路径对 AppError 子类仍然成立（`err as { partialUsage?: Usage }` 赋值语义不变）；`relayAbort` 在 run 结束时摘除，不泄漏监听（每 run 最多 1 个）。

## 阶段 4：验证证据（实跑，不是「应该」）

| 证据 | 命令 | 结果 |
|---|---|---|
| eval 全量 | `eval_run` | 129/129，12 套件满分（本轮跑了两次，均在 129） |
| server tsc | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | exit 0，空输出（末次 12.3s） |
| client tsc | 同上（cwd=client） | exit 0，空输出（19.8s，本轮无 client 改动） |
| 行数棘轮 | `node ../scripts/check-file-size.mjs`（cwd=server） | 942/942 达标，0 越线 |
| S-1 探针 | `node --import tsx ../.artifacts/probe-idle.mts`（cwd=server） | **5/5 PASS**：默认阈值 120000；A 有数据不误杀；B 静默 41ms 触发 `UPSTREAM_TIMEOUT/504`；C dispose 后不触发；D `parseUpstreamSSE` 映射 504 |
| 定向套件 | 8 个文件（阶段 0 表） | 11/11、5/5、5/5、11/11、8/8、5/5、12/12、7/7 |
| 未跑（UNEXEC） | `server && npm run test:acceptance`、`bash scripts/e2e.sh` | 体量/时窗原因，未跑；不宣称等价于全量 |

## 汇总（本轮终态）

- 问题分布：**P1 1（未修·环境）/ P2 1（已修）/ P3 2（1 已修、1 记录）**。前三轮修复回归全绿。
- 改动面（全部落盘）：
  - `server/src/providers/stream-idle-watchdog.ts` **新增**（85 行，D2）
  - `server/src/providers/openai-compatible.adapter.ts` 接线 + 注释压缩净增 0（710 行 = 上限，D2）
  - `.artifacts/probe-idle.mts` 探针（临时证据，不入库）
- 归属：`server/src/providers/**` 在 `change-domain` 属 **D2（服务层，首次需人批）**；本轮为显式人工指令（任务要求实现 S-1），attribution=human。触及 human-owned（`tests/`、`judge/`、`krsi/`、`rsi/`、`eval/`、`scripts/`、`self-upgrade/`、`server/src/services/rsi/`）：**无**。
- 遗留（诚实列示，5 项）：
  1. `change-domain` 正则表收敛：方案+补丁已给（2.1），D4 需人工 promote。
  2. `file-size-baseline.json` 移除 ssrf-guard 豁免：补丁已给（2.2），scripts/ 归人所有。
  3. `code_review` 对抗模式：上游 APIG.0602 未恢复，非本地。
  4. `code_search` 运行态盲区：需 build+重启（或 harness 侧同修）后复验，UNEXEC。
  5. server 全量 `test:acceptance` / `e2e.sh` 未跑（UNEXEC）。