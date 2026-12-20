# RSI 测试备注 · 第 4 轮（RSI-TEST-NOTES-4）

> 对应审查日志 `RSI-REVIEW-LOG-4.md`。只记录**可复现的测试路径**：测什么、怎么跑、预期看到什么。
> 所有「预期值」来自本轮实跑；未跑的一律标 UNEXEC。
> 本轮**没有新增/修改仓库内测试文件**（`tests/` 归人所有）；S-1 的证据用 `.artifacts/probe-idle.mts` 探针 + 既有 8 套定向回归。

## 1. 三道必跑门（每次改 `server/src` 或 `client/src` 都要）

### 1.1 类型面（真 tsc，不用 `type_check` 代打）

- **目的**：抓住编辑残留（TS1128/TS1005）与跨包类型不匹配。历史教训：`type_check` 工具曾对残留语法误报「无错误」，只有真 `tsc --noEmit` 说了算。
- **运行**：
  - `cd server && node node_modules/typescript/bin/tsc --noEmit`
  - `cd client && node node_modules/typescript/bin/tsc --noEmit`
- **预期**：两条都 **exit 0 且 stdout/stderr 为空**。本轮实跑：server 12.3s / client 19.8s，均空输出。
- **红灯样例（本轮真实踩到）**：新模块首版用全局 `ReadableStreamReadResult` → `error TS2304: Cannot find name 'ReadableStreamReadResult'`（2 处）。修法：本地判别联合 `ChunkReadResult`。看到 TS2304 先查 tsconfig 的 `lib`，不要急着加 `any`。

### 1.2 行数棘轮

- **目的**：增量文件 ≤300 行；存量豁免「只许缩不许涨」，禁止抬 `scripts/file-size-baseline.json` 的 ceiling。
- **运行**：`cd server && node ../scripts/check-file-size.mjs`
- **预期**：`扫到 942 个文件 / 942 达标 / 0 越线（上限 300 行，存量豁免 91 件）` + `[PASS]`。
- **红灯样例（本轮真实踩到）**：`FAIL server/src/providers/openai-compatible.adapter.ts 721 行 —— 比棘轮上限 710 多了 11 行`。
  处置顺序：**先压代码净增/拆文件，再考虑压注释**；抬 ceiling 是最后手段且要 `attribution=human` + `_raisedReason`。本轮压注释 11 行回落 710。
- **观察项**：输出里的「可出清单 ssrf-guard.ts 已缩到 297 行」= 该豁免可删，补丁见日志 2.2（本轮不改 scripts/）。

### 1.3 eval 缺陷夹具

- **目的**：12 个真实缺陷模式的回归（slugify / chunk / parse_kv / interval_merge / parse_query / to_roman / inventory_rollup / job_queue / csv_import / json_patch / bank_ledger / rsi_report_parse），总分含隐藏用例。
- **运行**：`eval_run`（不传 suite = 全量）。
- **预期**：`129/129（100%）`、每套 `hiddenFailures: 0`。本轮跑两次均 129/129。

## 2. 改动面定向回归（本轮 8 套，全绿）

| 套件 | 覆盖的既有修复 | 预期 |
|---|---|---|
| `tests/management-guard.test.ts` | 渠道令牌并列校验（round 3） | 11/11 |
| `tests/code-review/review.service.test.ts` | 争议 Schema 归一（round 3） | 5/5 |
| `tests/code-review/adversary.service.test.ts` | 对抗轮次与去重（round 3） | 5/5 |
| `tests/ssrf-guard.test.ts` | 重定向 opts 透传（round 3） | 11/11 |
| `tests/adapter.test.ts` | 连接超时/轮换/流式基础（本轮改动主面） | 8/8 |
| `tests/upstream-sse-usage.test.ts` | `parseUpstreamSSE` 的 usage 与分片（签名兼容性） | 5/5 |
| `tests/provider-probe.test.ts` | AC-01 探测语义 | 12/12 |
| `tests/providers-limits.test.ts` | 限流/预算 | 7/7 |

运行方式：`test.run`（`file` 指到具体文件，`root=server`）。

## 3. S-1 看门狗探针（本轮新增证据）

- **目的**：证明四件事——(A) 有数据时看门狗不误杀；(B) 静默超过阈值会 **触发一次** `onIdle` 并 reject `IdleAbortError`（`code=UPSTREAM_TIMEOUT`、`status=504`，且耗时 ≥ 阈值）；(C) `dispose()` 后计时器不再触发；(D) 经 `parseUpstreamSSE` 消费时错误映射为 504（`onIdle` 被调一次）。另加 (0) 默认阈值必须是 120 000ms。
- **运行**：`cd server && node --import tsx ../.artifacts/probe-idle.mts`
- **预期输出**（本轮实跑，5/5 PASS，阈值用 30~40ms 避免拖时长）：

```
PASS 0 默认阈值 120s — 120000
PASS A 有数据不误杀 — fired=0
PASS B 静默触发超时 — fired=1 code=UPSTREAM_TIMEOUT status=504 elapsed=41ms
PASS C dispose 后不再触发 — fired=0
PASS D parseUpstreamSSE 映射 504 — code=UPSTREAM_TIMEOUT aborted=1 elapsed=40ms

5/5 PASS
```

- **两个必须知道的坑**：
  1. 看门狗计时器刻意 `unref()`（不拖住进程）。**裸探针没有其它 ref 句柄时，会在 read 仍 pending 时以 exit 0 退出，只打印前两行 —— 看起来像通过**。探针必须自持 `setInterval` ref 句柄（本探针已内置）。
  2. 探针 import 路径写 `../server/src/...js`（tsx 会映射到 `.ts`），并且文件名必须是 `.mts`：`.mjs` 下 `import type` 与 `.ts` 解析路径容易踩坑。

## 4. 端到端（未跑，UNEXEC）：真 SSE 上验证 120s 语义

本轮只做了单元级探针，**没有跑真实服务 + 真上游的 120s 端到端**。人工复验步骤（约 3 分钟）：

1. 起一个「假上游」：监听本地端口，收到请求后立刻回 `200 + text/event-stream` 头发一个分片，然后**不发任何数据也不关连接**（模拟网关卡死）。
2. 以该 `baseUrl` 配置一个 provider，`POST /api/v1/agent/stream` 发起 run。
3. **预期**：前 120s 客户端每 15s 收到 `: ping` 心跳、无内容事件；到 120s 时收到 `event: error`（消息含「上游流式响应连续 120s 未发送任何数据」，错误码 `UPSTREAM_TIMEOUT`），服务端主动断开假上游连接；`GET /agent/trial-status`/并发槽位应在 run 结束后释放，可立即发起下一次 run。
4. 反例（防误杀）：跑一个 >120s 的合法长工具（如大套件验证），**不应**被看门狗打断——因为期间上游本就在空闲、工具执行不走上游流（这正是把看门狗放在上游读侧而不是 SSE 写侧的理由）。

## 5. 建议的永久化（交人决定，`tests/` 归人所有）

若要把探针升级成仓库测试，建议新增 `server/tests/providers-idle-watchdog.test.ts`（`attribution=human`，随后重锚基线），4 条用例直接对应探针 A-D：

```ts
// 伪代码骨架（vitest）
it('silent stream → UPSTREAM_TIMEOUT/504', async () => {
  const rs = new ReadableStream<Uint8Array>({ start() {} });
  const wd = createIdleWatchdog(rs.getReader(), 30, () => { fired++; });
  await expect(wd.read()).rejects.toMatchObject({ code: 'UPSTREAM_TIMEOUT', status: 504 });
  expect(fired).toBe(1);
});
```

注意：测试进程本身有 ref 句柄（vitest worker），不会踩 §3 的提前退出坑；但仍建议每条用例 `wd.dispose()` + `reader.cancel()` 收尾。