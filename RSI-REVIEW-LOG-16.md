# RSI 第十六轮审查交付日志

> 日期：2026-12-10
> 范围：provider 模型探测状态与同步日志仓储（`server/src/repositories/provider-model.repository.ts`）。
> 对抗模式：`code.review` 上游本轮返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」；probe16 6/6 通过。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，失败/条件不具备写 FAIL/UNEXEC。

---

## P1（运行期字段全空，已修）

### provider-model 的 SQL 列名与 TypeScript 类型不符

- 位置：`provider-model.repository.ts` 的 `getProbeStatus`
- 发现：
  - SQL 选的是 snake_case：`probe_status, last_probed_at, deprecated_at`；
  - 泛型/返回值却写成 camelCase：`{ probeStatus, lastProbedAt, deprecatedAt }`，并用了 `as` 强转；
  - 运行期对象键仍是 snake_case，`providers.controller.ts` 的
    ```ts
    probeStatus = modelProbe.probeStatus;
    lastProbedAt = modelProbe.lastProbedAt;
    deprecatedAt = modelProbe.deprecatedAt;
    ```
    全部拿到 `undefined`；
  - 后续 `probeStatus === 'unknown'` 为 false，`provider_capabilities` 与 `model.deprecated` 两条回落都被跳过，接口的 EOL 状态字段直接缺失。
- 处置：SQL 显式 alias 成与类型一致的 camelCase：
  ```ts
  getProbeStatus(provider: string, model: string): { probeStatus: ProbeStatus; lastProbedAt: number | null; deprecatedAt: number | null } | undefined {
    return this.db.get<{ probeStatus: ProbeStatus; lastProbedAt: number | null; deprecatedAt: number | null }>(
      `SELECT probe_status AS probeStatus, last_probed_at AS lastProbedAt, deprecated_at AS deprecatedAt
         FROM provider_models WHERE provider = ? AND model = ?`,
      [provider, model],
    );
  }
  ```
- 验证：probe16 6/6 —— `probeStatus === 'deprecated'`、`lastProbedAt === 111`、SQL 含 `AS probeStatus`。

---

## P2（同步日志，已修）

### P2-1 同步状态不分来源

- 位置：`ModelSyncLogRepository.status(sourceUrl)`
- 发现：
  - 查询是 `SELECT * FROM model_sync_log ORDER BY occurred_at DESC LIMIT 1`，**全局最近一条**；
  - 返回值却用入参 `sourceUrl` 回填；
  - 多来源时，A 来源的状态会显示 B 来源最近一次的结果；`sourceUrl` 只用于展示，未参与查询。
- 处置：按来源过滤：
  ```ts
  const row = this.db.get<SyncLogRow>(
    'SELECT * FROM model_sync_log WHERE source_url = ? ORDER BY occurred_at DESC LIMIT 1',
    [sourceUrl],
  );
  ```
- 验证：probe16 —— SQL 含 `source_url = ?`；A 来源拿到自己的 error 行；B 来源 `lastStatus === 'never'`。

### P2-2 坏 detail JSON 让状态接口 500

- 位置：`ModelSyncLogRepository.status`
- 发现：`row.detail ? JSON.parse(row.detail) : {}` 无 try/catch。`detail` 是历史日志里的自由文本，半截/损坏 JSON 会让 `/providers` 状态读取整体抛错。
- 处置：
  ```ts
  let detail: { providerCount?: number; modelCount?: number } = {};
  if (row.detail) {
    try {
      detail = JSON.parse(row.detail) as { providerCount?: number; modelCount?: number };
    } catch {
      detail = {};
    }
  }
  ```
- 验证：probe16 用 `detail: '{bad json'` 验证不抛，`lastProviderCount === null`、`lastStatus === 'error'` 保留。

---

## P3（记录，未改）

1. **`getLatestSnapshot` 裸 `JSON.parse`**
   - `capabilities_json` 损坏会让快照读取整体失败；与 status 的 detail 同类，建议统一 `safeJsonParse` 辅助。

2. **`recent(limit)` 不按来源过滤**
   - 作为「全局同步历史」语义可以接受，但与 `status(sourceUrl)` 的口径不一致；需确认 UI 是否要按来源分栏。

3. **`upsertProbeStatus` 的 `probeStatus` 入参无运行时校验**
   - 类型是 `ProbeStatus`，但调用方可能传任意字符串原样入库；可在服务层加枚举断言。

4. **环境导致的既有用例失败（非本轮代码）**
   - `tests/author-model-resolution.test.ts:35` 断言「真实 `.env` 下解析出的模型不是 gpt-4o」失败：`expected 'gpt-4o' not to be 'gpt-4o'`。
   - `resolveAuthorModel` 在当前 `.env` 下回落到 `gpt-4o`；需要 `RSI_AUTHOR_MODEL`/`TRIAL_MODEL` 配置。测试属人所有，未改；已记入 ROUND10 测试备注。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe16.ts`（探测状态/同步日志） | PASS（6/6） |
| `tests/model-sync.service.test.ts` | PASS（8/8） |
| `tests/model-sync.integration.test.ts` | PASS（5/5） |
| `tests/author-model-resolution.test.ts` | FAIL（5/6，环境：`.env` 未配作者模型） |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；provider-model.repository 约 175 行） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe16.ts
cd server && node node_modules/vitest/vitest.mjs run tests/model-sync.service.test.ts tests/model-sync.integration.test.ts tests/author-model-resolution.test.ts --reporter=verbose
cd server && node ../scripts/check-file-size.mjs
```

FAIL 原文（环境）：

```text
FAIL tests/author-model-resolution.test.ts > 真实 .env 下解析出的模型不是 gpt-4o
AssertionError: expected 'gpt-4o' not to be 'gpt-4o'
```

UNEXEC：

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- `provider-model.repository.ts` 无专用 `*provider-model*` 用例；probe16 用 fake db 断言 SQL/返回契约，未跑真实 SQLite 查询计划。
- `getLatestSnapshot` 的坏 `capabilities_json` 未构造用例。

遗留项（沿用，状态不变）：

- `scripts/file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` / `RSI_AUTHOR_MODEL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。

---

## 变更文件

- 修改：`server/src/repositories/provider-model.repository.ts`（探测状态列别名、同步日志来源过滤与坏 JSON 容错）
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND10-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe16.ts`（可删除）

采纳边界：`server/src/repositories/` 不在 D1 自动采纳面，合并时需人工 promote。