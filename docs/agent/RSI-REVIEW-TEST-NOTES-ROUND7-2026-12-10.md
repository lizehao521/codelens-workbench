# RSI 审查测试运行备注（第七轮，2026-12-10）

> 对应审查轮次：SSE 写路径（utils/sse）与参数摘要（utils/digest）。
> 纪律：未改动 `tests/`；跑过写 PASS，条件不具备写 UNEXEC。

## 1. SSE 坏数据 / 断连（probe11）

- 目的：
  1. `res.destroyed === true` 时不得再写帧；
  2. 循环引用 / BigInt 等无法 JSON 序列化的数据不得把异常抛回 Runner，降级为 `data: null`；
  3. 正常对象照常序列化；
  4. `res.write` 抛错时 SSE helper 不向外抛。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe11.ts
  ```
- 预期：`probe11: 6/6 passed`，退出码 0。
- 实跑：PASS（6/6）。

## 2. 参数摘要的 `__proto__` 键（probe12）

- 目的：
  1. `{"__proto__":{"polluted":true}}` 与 `{}` 必须得到不同摘要（旧实现 `out[key] =` 触发原型 setter，键被吞掉）；
  2. 摘要过程不得污染全局 `Object.prototype`；
  3. 普通参数键序无关；
  4. volatile 键（`timeoutMs`）仍被剔除，既有语义不变。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe12.ts
  ```
- 预期：`probe12: 5/5 passed`，退出码 0。
- 实跑：PASS（5/5）。

## 3. 回归用例

统一运行方式：

```bash
cd server && node node_modules/vitest/vitest.mjs run <文件> --reporter=dot
```

| 用例 | 目的 | 预期 | 实跑 |
| --- | --- | --- | --- |
| `tests/sse-backpressure.test.ts` | SSE 背压中止语义 | 全绿 | 3/3 PASS |
| `tests/digest.test.ts` | 参数规范化 / 摘要稳定性 | 全绿 | 5/5 PASS |
| `tests/approval-service.test.ts` | 审批 token 绑定与状态机 | 全绿 | 9/9 PASS |
| `tests/approval-secret.test.ts` | 审批密钥/常量时间比较 | 全绿 | 5/5 PASS |

## 4. 闸门

| 检查 | 结果 |
| --- | --- |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；sse/digest 均远低于 300 行） |

client 本轮零改动，未重跑 client 类型检查。

## 5. UNEXEC

- `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例（React 19 `act` 运行态不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- `sendSSEEvent` 在真实 socket 半关闭时的行为（Node 的 `write` 时序）未做端到端验证，仅以 fake res 覆盖。

## 6. 遗留（沿用）

- `file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。
- `canonicalizeArgs` 在所有深度剔除 `timeoutMs`/`maxBytes`/`maxEntries`/`contextLines`：同名字段若在某工具里语义重要，审批摘要不会绑定其变化。当前视为「执行旋钮」的有意设计，建议在审批文档中明示。