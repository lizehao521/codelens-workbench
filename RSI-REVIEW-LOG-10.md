# RSI 第十轮审查交付日志

> 日期：2026-12-10
> 范围：审批去重的路径基准（approval-dedup）与图表 Hook 的异步竞态/Worker 生命周期（useChartData）。
> 对抗模式：`code.review` 上游仍为 HTTP 503（CodeArts 临时凭据过期），本轮采用「静态闸门 + 分层深读 + 可执行探针」的自递归对抗；探针 `tmp/rsi-probe6.ts` 4/4 通过。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

---

## P1（授权语义缺陷，已修）

### approval-dedup 以 cwd 解析相对路径 → 改用 sandboxRoot

- 位置：`server/src/services/agent/approval-dedup.service.ts` 的 `keyFor`
- 发现：
  - `effect.items[].path` 来自工具展示层，通常 **是沙箱相对路径**（如 `src/a.ts`）。旧实现 `path.resolve(item.path)` 以服务进程 **cwd** 为基准：
    1. cwd 在沙箱外（如从 `server/` 启动）时，解析结果不在 `sandboxRoot`/`allowedDirs` 内 → 去重整体失效，功能静默关闭；
    2. cwd 恰在沙箱内时，不同真实目录会折叠成同一个 key（`<cwd>/src`），把 A 目录的审批授权复用到 B 目录。
- 处置：相对路径改用 `path.resolve(ctx.sandboxRoot, item.path)`，绝对路径保持原样；敏感路径判定与 `dirs` 去重逻辑不变。
- 验证：`tmp/rsi-probe6.ts` 4/4 —— 相对路径非 null、`dir === <sandbox>/src`、key 使用解析后的目录、相对 `.env` 仍返回 null（红线）。
- 回归：`tests/approval-dedup.test.ts` 4/4 PASS。注意该用例全部使用绝对路径，**不能单独证明本缺陷已修**，探针为补位证据；建议后续正式用例增加相对路径断言（测试属人所有，本轮未改）。
- 约束：文件 90 行，远低于 300 行上限。

---

## P2（客户端异步竞态与 Worker 生命周期，已修）

### P2-1 旧 compute 的晚到结果覆盖新图表

- 位置：`client/src/hooks/useChartData.ts` 的 `useChartData`
- 发现：effect 只用局部 `cancelled` 控制最后的 `loading:false`；`compute` 内部的成功/失败 `setState` 完全不感知失效。快速切换 `data`/`theme` 或组件卸载后，旧 `compute` 的晚到结果会把新 option 覆盖掉（卸载后还会 setState）。
- 处置：新增 `seqRef` 请求序号；`compute` 开始时 `const seq = ++seqRef.current`，所有 `setState` 前判 `stale()`；effect 清理时 `seqRef.current += 1`，使在途结果失效。StrictMode 双挂载下第一轮结果会自动作废。
- 验证：UNEXEC（本运行态无浏览器 Worker，`.tsx` 组件用例受 React 19 `act` 运行态不匹配影响）；已由 `tsc --noEmit` 与代码走查覆盖。后续补测口径见测试备注。

### P2-2 Worker onerror 后留下死 Worker

- 位置：`useChartData` 的 `createWorkerProxy().getWorker`
- 发现：`worker.onerror` 只 reject 当前 pending 并 `clear()`，不置空 `worker`；下一次 `compute` 仍向已崩溃的 Worker `postMessage`，新 Promise 永挂，图表一直 loading。
- 处置：
  ```ts
  worker.onerror = (err: ErrorEvent) => {
    pending.forEach((p) => p.reject(new Error(err.message || 'worker error')));
    pending.clear();
    worker?.terminate();
    worker = null;
  };
  ```
  下一次 `getWorker()` 重建 Worker。
- 验证：UNEXEC（同上）；代码路径为单分支，重建逻辑由 `if (!worker)` 保证。

---

## P3（资源泄漏 / 死代码，已修）

### P3-1 无 Worker 时 pending 条目泄漏

- 位置：`useChartData` 的 `compute`
- 发现：旧顺序先 `pending.set(nextId, ...)` 再 `getWorker().postMessage(...)`。`Worker` 不可用（`getWorker()` 返回 null）或构造抛错时，Promise 已 reject，但条目永久留在 `pending` Map；在无 Worker 环境下每次 compute 泄漏一条。
- 处置：先取 `w = getWorker()`，为空立即 `reject(new Error('图表 Worker 不可用'))` 并 return，之后再登记 pending 并 `postMessage`。
- 验证：UNEXEC（同上）；逻辑上 `pending.size` 不再因无 Worker 增长。

### P3-2 模块级死变量 `proxy`

- 位置：`useChartData.ts` 模块顶部
- 发现：`let proxy: ReturnType<typeof createWorkerProxy> | null = null;` 从未赋值，`useRef(proxy ?? createWorkerProxy())` 永远走后者，属死代码，误导读者以为存在模块级单例。
- 处置：删除死变量，改为 `const proxyRef = useRef(createWorkerProxy());`；`if (!proxyRef.current) proxyRef.current = createWorkerProxy()!` 保留（SSR 下首次为空时再试一次）。
- 验证：`tsc --noEmit` 0 error；文件 127 行。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe6.ts`（审批去重相对路径） | PASS（4/4） |
| `tests/approval-dedup.test.ts` | PASS（4/4） |
| `tests/chart-option.test.ts` | PASS（6/6，纯函数，不覆盖 Hook 竞态） |
| server `tsc --noEmit` | PASS（0 error） |
| client `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；useChartData 127 行、approval-dedup 90 行） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe6.ts
cd server && node node_modules/vitest/vitest.mjs run tests/approval-dedup.test.ts --reporter=dot
cd client && node node_modules/vitest/vitest.mjs run tests/chart-option.test.ts --reporter=dot
cd server && node ../scripts/check-file-size.mjs
```

UNEXEC：

- `useChartData` 的竞态与 Worker 生命周期（无浏览器 Worker 环境；`.tsx` 组件用例 `act is not a function`）。后续应补：快速切换 data 后最终 state 属于最后一次入参、`worker.onerror` 后下一轮 compute 成功、`Worker` 缺失时立即 reject 且 `pending.size === 0`。
- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 临时凭据过期）。

遗留项（沿用，状态不变）：

- `scripts/file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。

---

## 变更文件

- 修改：`server/src/services/agent/approval-dedup.service.ts`（相对路径基准）
- 修改：`client/src/hooks/useChartData.ts`（请求序号、Worker 重建、pending 泄漏、死变量）
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND4-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe6.ts`（可删除）

采纳边界：`server/src/services/agent/` 与 client `src/hooks/` 均不在 D1 自动采纳面，合并时需人工 promote。