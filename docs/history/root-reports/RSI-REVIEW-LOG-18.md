# RSI 第十八轮审查交付日志

> 日期：2026-12-10
> 范围：策略仓储（`server/src/repositories/policy.repository.ts`）——π 的版本面。
> 对抗模式：`code.review` 上游本轮返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」；probe19 8/8 通过。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

---

## P2（策略面，已修）

### P2-1 坏 JSON 让整个策略面 500

- 位置：`policy.repository.ts` 的 `getCurrent` / `getVersion`
- 发现：
  - 两处都直接 `JSON.parse(row.policy_json) as Policy`，无 try/catch、无形状校验；
  - `policy_versions` 是 append-only 历史，任何一行被截断/损坏（磁盘、半写、手工改库），都会让 Update 闭环、策略读取、回滚审计一起抛错；
  - 仓储里已有 `EMPTY_POLICY`「无记录时回落」的设计，但没覆盖「有记录但坏」的情况。
- 处置：
  ```ts
  /** 坏 JSON/形状不符 → null（由调用方决定回落，不让整个策略面 500）。 */
  function parsePolicy(raw: string): Policy | null {
    try {
      const parsed = JSON.parse(raw) as Partial<Policy> | null;
      if (!parsed || typeof parsed !== 'object') return null;
      if (!Array.isArray(parsed.lessons) || !parsed.thresholds || typeof parsed.thresholds !== 'object') return null;
      return parsed as Policy;
    } catch {
      return null;
    }
  }
  ```
  - `getCurrent`：`parsePolicy(...) ?? structuredClone(EMPTY_POLICY)`，保留真实 `version` 便于定位；
  - `getVersion`：坏 JSON 返回 `undefined`，不抛。
- 验证：probe19 在真实内存 SQLite 上写入坏 `policy_json`，`getCurrent` 不抛且回落空策略；`getVersion` 返回 undefined。

### P2-2 版本号「先读 max 再写」的竞争条件

- 位置：`policy.repository.ts` 的 `insertVersion`
- 发现：
  ```ts
  const version = this.getCurrent().version + 1;
  this.db.run(`INSERT INTO policy_versions (version, ...) VALUES (?, ...)`, [version, ...]);
  ```
  - 读 max 与插入是两条语句；并发/多进程下两个写入者可拿到同一个 version；
  - 若 `version` 有 UNIQUE 约束，后写者抛错；若没有，则静默覆盖历史版本，破坏 append-only 审计。
- 处置：版本计算与插入合并成单条原子语句：
  ```ts
  const row = this.db.get<{ version: number }>(
    `INSERT INTO policy_versions (version, policy_json, parent_version, source_judgment, created_at)
     VALUES ((SELECT COALESCE(MAX(version), 0) + 1 FROM policy_versions), ?, ?, ?, ?)
     RETURNING version`,
    [JSON.stringify(policy), parentVersion, sourceJudgment, Date.now()],
  );
  if (!row) throw new Error('policy_versions insert returned no row');
  return row.version;
  ```
- 验证：probe19 连续插入得到 version 1、2；`getCurrent` 与 `getVersion(1)` 均正确。

---

## P3（已修）

### EMPTY_POLICY 共享引用污染

- 位置：`policy.repository.ts` 的 `getCurrent` 空库分支
- 发现：无记录时直接返回常量 `EMPTY_POLICY` 引用；调用方若 `policy.lessons.push(...)`，会污染后续所有空策略读取（同一进程内）。
- 处置：返回 `structuredClone(EMPTY_POLICY)`；probe19 验证返回对象不是常量引用，修改后再次读取仍为空。
- 备注：`EMPTY_POLICY` 仍以可变对象导出，外部直接引用后修改仍可能污染常量；本轮只在仓储返回处 clone，未冻结常量。

---

## P3（记录，未改）

1. **坏 JSON 静默回落无告警**
   - `getCurrent` 回落空策略，但没有 logger；排障时无法区分「真的空」与「数据损坏」。建议接入日志设施。

2. **`EMPTY_POLICY` 可变导出**
   - 可 `Object.freeze`（含深层），但可能影响现有调用方直接修改的代码。

3. **`INSERT ... RETURNING` 的 SQLite 版本约束**
   - 依赖 SQLite 3.35+；当前 Node 内置 SQLite 支持，更老运行态未验证，建议在启动检查/文档中注明。

4. **多进程并发未实测**
   - probe19 只验证单连接下原子语句的行为；真实多进程写同一 DB 文件的竞争未构造。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe19.ts`（策略版本/坏 JSON/引用隔离） | PASS（8/8） |
| `tests/policy.repository.test.ts` | PASS（4/4） |
| `tests/policy-versions.test.ts` | PASS（10/10） |
| `tests/policy-rollback.test.ts` | PASS（8/8） |
| `tests/update-closed-loop.test.ts` | PASS（6/6） |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；policy.repository 约 105 行） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe19.ts
cd server && node node_modules/vitest/vitest.mjs run tests/policy.repository.test.ts tests/policy-versions.test.ts tests/policy-rollback.test.ts tests/update-closed-loop.test.ts --reporter=dot
cd server && node ../scripts/check-file-size.mjs
```

UNEXEC：

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- 多进程并发写同一 SQLite 文件的真实竞争未构造。
- `INSERT ... RETURNING` 在 SQLite < 3.35 的行为未验证。

遗留项（沿用，状态不变）：

- `scripts/file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` / `RSI_AUTHOR_MODEL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。

---

## 变更文件

- 修改：`server/src/repositories/policy.repository.ts`（坏 JSON 守卫、原子版本递增、空策略副本）
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND12-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe19.ts`（可删除）

采纳边界：`server/src/repositories/` 不在 D1 自动采纳面，合并时需人工 promote。