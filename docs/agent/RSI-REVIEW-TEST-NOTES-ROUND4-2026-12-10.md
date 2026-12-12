# RSI 审查测试运行备注（第四轮，2026-12-10）

> 对应审查轮次：审批去重路径基准（approval-dedup）与图表 Hook 异步竞态（useChartData）。
> 纪律：未改动 `tests/`；跑过写 PASS，条件不具备写 UNEXEC。

## 1. 审批去重路径基准（probe6）

- 目的：`effect.items[].path` 为沙箱相对路径时，`keyFor` 必须以 `sandboxRoot` 为基准解析，而不是服务进程 cwd；同时相对路径的 `.env` 仍须命中去重红线。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe6.ts
  ```
- 预期：`probe6: 4/4 passed`，退出码 0。
- 实跑：PASS（4/4）。
- 覆盖断言：
  1. 相对路径 `src/a.ts` 返回非 null；
  2. `dir === <sandboxRoot>/src`；
  3. `key === r1|<sandboxRoot>/src|fs.write`；
  4. 相对路径 `.env` 仍返回 null（红线）。

配套用例（现有用例使用绝对路径，不覆盖本缺陷，但验证无回归）：

```bash
cd server && node node_modules/vitest/vitest.mjs run tests/approval-dedup.test.ts --reporter=dot
```

实跑 4/4 PASS。

## 2. 图表 Hook 异步竞态（useChartData）

- 目的：
  1. 依赖变化/卸载后，旧 `compute` 的晚到结果不得再 `setState`（seqRef 失效）；
  2. Worker `onerror` 后必须置空，下一轮 compute 重建 Worker，避免死 Worker 让 Promise 永挂；
  3. 无 Worker 时立即 reject，不把 pending 条目留在 Map 里。
- 运行方式：本运行态无浏览器 Worker，且 `.tsx` 组件用例受 `act is not a function` 影响，**未构造可执行用例（UNEXEC）**；由 `tsc --noEmit` 与代码走查覆盖。
- 预期（后续在有 Worker 的环境补测）：
  - 快速切换 `data`：最终 state 对应最后一次入参；
  - 触发 `worker.onerror` 后下一次 compute 能成功返回；
  - `globalThis.Worker` 缺失时 compute 立即 reject，`pending.size === 0`。
- 现有纯函数用例：
  ```bash
  cd client && node node_modules/vitest/vitest.mjs run tests/chart-option.test.ts --reporter=dot
  ```
  实跑 6/6 PASS（覆盖 option 构造，不覆盖 Hook 竞态）。

## 3. 闸门

| 检查 | 结果 |
| --- | --- |
| server `tsc --noEmit` | PASS（0 error） |
| client `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；useChartData 127 行、approval-dedup 90 行） |

## 4. UNEXEC

- `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例（React 19 `act` 运行态不匹配）。
- useChartData 的 Worker 竞态（需要真实 Worker 环境）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。

## 5. 遗留（沿用）

- `file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。