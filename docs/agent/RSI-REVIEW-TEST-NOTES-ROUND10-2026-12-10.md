# RSI 审查测试运行备注（第十轮，2026-12-10）

> 对应审查轮次：provider 模型探测状态仓储与同步日志仓储（`server/src/repositories/provider-model.repository.ts`）。
> 本轮 `code.review` 上游返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」。
> 纪律：未改动 `tests/`；跑过写 PASS，失败/条件不具备写 FAIL/UNEXEC。

## 1. 探测状态列名与同步日志来源（probe16）

- 目的：
  1. `getProbeStatus` 返回对象的键必须是 camelCase（`probeStatus`/`lastProbedAt`/`deprecatedAt`）；旧实现 SQL 选 snake_case 列再强转类型，运行期全是 `undefined`；
  2. `ModelSyncLogRepository.status(sourceUrl)` 必须按来源过滤，不能把别的来源最近一条日志当成当前来源状态；
  3. 历史日志 `detail` 是坏 JSON 时，状态接口不得整体抛错。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe16.ts
  ```
- 预期：`probe16: 6/6 passed`，退出码 0。
- 实跑：PASS（6/6）。
- 覆盖：
  1. `probe.probeStatus === 'deprecated'`；
  2. `probe.lastProbedAt === 111`；
  3. SQL 含 `AS probeStatus`；
  4. 日志查询 SQL 含 `source_url = ?`；
  5. 坏 `detail` JSON 不抛，`lastProviderCount === null`；
  6. 另一个来源无日志 → `lastStatus === 'never'`。

## 2. 回归用例

统一运行方式：

```bash
cd server && node node_modules/vitest/vitest.mjs run <文件> --reporter=dot
```

| 用例 | 目的 | 预期 | 实跑 |
| --- | --- | --- | --- |
| `tests/model-sync.service.test.ts` | 同步服务状态/重试 | 全绿 | 8/8 PASS |
| `tests/model-sync.integration.test.ts` | 同步落库与快照 | 全绿 | 5/5 PASS |
| `tests/author-model-resolution.test.ts` | 出题人模型解析 | 全绿 | 5/6 FAIL（见下） |

### FAIL 说明（环境，不是本轮代码回归）

`author-model-resolution.test.ts:35` 断言「真实 `.env` 下解析出的模型不是 gpt-4o」失败：

```text
AssertionError: expected 'gpt-4o' not to be 'gpt-4o'
```

`resolveAuthorModel` 在当前 `.env` 下回落到 `gpt-4o` 默认值；这是 `server/.env` 未设置 `RSI_AUTHOR_MODEL`/`TRIAL_MODEL` 的环境漂移，同一类问题已记录在遗留项（`DEEP_ASSESSOR_BASE_URL` 漂移）。本轮未改 `.env`、未改该用例；需要运维补齐环境变量后重跑。

## 3. 闸门

| 检查 | 结果 |
| --- | --- |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；provider-model.repository 约 175 行） |

client 本轮零改动，未重跑 client 类型检查。

## 4. UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例（React 19 `act` 运行态不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- `provider-model.repository.ts` 没有专用的 `*provider-model*` 用例；probe16 用 fake db 断言 SQL/返回契约，未跑真实 SQLite 查询计划。
- `getLatestSnapshot` 的 `capabilities_json` 仍是裸 `JSON.parse`，本轮未构造坏快照用例。

## 5. 遗留（沿用）

- `file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` / `RSI_AUTHOR_MODEL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。
- `getLatestSnapshot` 对 `capabilities_json` 的裸 `JSON.parse`：坏数据会让同步快照读取整体失败；与 status 的 detail 同类，未改。