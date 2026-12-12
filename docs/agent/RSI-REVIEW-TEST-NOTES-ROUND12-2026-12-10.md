# RSI 审查测试运行备注（第十二轮，2026-12-10）

> 对应审查轮次：策略仓储（`server/src/repositories/policy.repository.ts`）——版本写入原子性、坏 JSON 容错、默认策略引用隔离。
> 本轮 `code.review` 上游返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」。
> 纪律：未改动 `tests/`；跑过写 PASS，条件不具备写 UNEXEC。

## 1. 策略版本原子递增与坏 JSON（probe19）

- 目的：
  1. `insertVersion` 的 version 必须在 INSERT 内由 `SELECT MAX(version)+1` 算出并由 `RETURNING` 返回，不能「先读 max 再写」（并发/多进程会拿到同一版本）；
  2. `getCurrent` / `getVersion` 遇到损坏 JSON 不得抛错；`getCurrent` 回落到空策略但保留真实版本号；
  3. 无记录时返回的 `EMPTY_POLICY` 必须是新副本，调用方修改不能污染后续读取。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe19.ts
  ```
- 预期：`probe19: 8/8 passed`，退出码 0。
- 实跑：PASS（8/8）。
- 覆盖：
  1. 连续两次插入得到 version 1、2；
  2. `getCurrent` 返回最新策略；
  3. `getVersion(1)` 可取历史；
  4. 坏 `policy_json` 下 `getCurrent` 不抛；
  5. 坏 JSON 回落空策略；
  6. 坏 JSON 的 `getVersion` 返回 undefined；
  7. 空库返回的 policy 不是 `EMPTY_POLICY` 引用；
  8. 修改返回值后再次读取仍为空。

## 2. 回归用例

| 用例 | 目的 | 预期 | 实跑 |
| --- | --- | --- | --- |
| `tests/policy.repository.test.ts` | 策略仓储读写 | 全绿 | 4/4 PASS |
| `tests/policy-versions.test.ts` | 版本历史/回滚 | 全绿 | 10/10 PASS |
| `tests/policy-rollback.test.ts` | 回滚路径 | 全绿 | 8/8 PASS |
| `tests/update-closed-loop.test.ts` | Update 闭环 | 全绿 | 6/6 PASS |

运行方式：

```bash
cd server && node node_modules/vitest/vitest.mjs run tests/policy.repository.test.ts tests/policy-versions.test.ts tests/policy-rollback.test.ts tests/update-closed-loop.test.ts --reporter=dot
```

## 3. 闸门

| 检查 | 结果 |
| --- | --- |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；policy.repository 约 105 行） |

client 本轮零改动，未重跑 client 类型检查。

## 4. UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例（React 19 `act` 运行态不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- **多进程并发**写入同一 SQLite 文件的真实竞争未构造；probe19 只验证单连接下 `INSERT ... SELECT MAX ... RETURNING` 的原子语句行为。
- `INSERT ... RETURNING` 依赖 SQLite 3.35+；当前 Node 内置 SQLite 支持，未在更老版本验证。

## 5. 遗留（沿用）

- `file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` / `RSI_AUTHOR_MODEL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。
- `PolicyRepository.getCurrent` 坏 JSON 静默回落，未记录告警；排障时无法区分「空策略」与「数据损坏」，建议补 logger。
- `EMPTY_POLICY` 仍以可变对象导出，外部直接引用后修改会污染常量；本轮只在仓储返回处 clone，未冻结常量。