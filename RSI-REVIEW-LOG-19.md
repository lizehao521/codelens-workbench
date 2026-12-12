# RSI 第十九轮审查交付日志

> 日期：2026-12-10
> 范围：MCP 工具名净化（`server/src/services/mcp/mcp-tool-adapter.ts`），兼查 MCP 配置存储、trace 仓储、skill 仓储。
> 对抗模式：`code.review` 上游本轮返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」；probe20 7/7 通过。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

---

## P2（MCP 工具名冲突，已修）

### 非 ASCII 工具名净化后撞成同一 canonical

- 位置：`mcp-tool-adapter.ts` 的 `sanitizeSegment`
- 发现：
  - `sanitizeSegment` 把所有非 `[a-z0-9_]` 字符压成 `_`，再去首尾下划线；
  - 纯中文/纯标点工具名（如 `查询`、`删除`、`!!!`、`???`）会被压成空串；
  - 旧实现统一回落 `t_`，于是同一个 MCP server 下：
    - `查询` → `mcp.<server>.t_`
    - `删除` → `mcp.<server>.t_`
  - `registerAll` 按 canonical 注册，后写覆盖先写；模型调用 `mcp.<server>.t_` 时实际执行的是后注册的那个工具，属**调用路由到错误工具**；
  - 恶意/异常 MCP server 可以主动暴露多个此类名称来覆盖敏感工具（例如先注册 `safe`、再注册 `删除` 覆盖同一 canonical）。
- 处置：仅当“净化后为空”时，追加原名的 FNV-1a 稳定短哈希：
  ```ts
  function sanitizeSegment(segment: string): string {
    const collapsed = segment
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/_{2,}/g, '_')
      .replace(/^_+|_+$/g, '');
    if (collapsed.length === 0) {
      // 纯非 ASCII（如中文工具名）会被压成空串；直接回落 t_ 会让同一
      // server 下多个此类工具拿到同一个 canonical 名（后注册者覆盖前者），
      // 模型调用时路由到错误工具。用原名的稳定短哈希消歧。
      return `t_${stableSegmentHash(segment)}`;
    }
    return /^[a-z]/.test(collapsed) ? collapsed : `t_${collapsed}`;
  }

  /** FNV-1a 32-bit → 6 位 base36；只用于空净化结果的消歧，不参与 ASCII 命名。 */
  function stableSegmentHash(segment: string): string {
    let hash = 0x811c9dc5;
    for (const ch of segment) {
      hash ^= ch.codePointAt(0) ?? 0;
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(36).padStart(7, '0').slice(-6);
  }
  ```
- 兼容性：
  - ASCII 命名完全不变：`get-issue` → `get_issue`、`2fast` → `t_2fast`、`Echo` → `echo`；
  - 只有旧实现会撞成空 `t_` 的那些名称发生变化；
  - 同一个中文名多次调用结果稳定（确定性哈希，无随机 nonce）。
- 验证：probe20 7/7 —— `查询`≠`删除`、`!!!`≠`???`、同名稳定、三条 ASCII 回归断言。

---

## P3（记录，未改）

1. **ASCII 范围内仍可能撞名**
   - `get-issue` 与 `get issue` 都净化成 `get_issue`；canonical 必须保持确定性，不能在函数内按注册顺序加后缀。
   - 建议在 `registerAll` 检测同一 server 内 canonical 重复并拒绝/显式消歧，属注册表层改动。

2. **`mcp-config.store.patch` 不校验字段形状**
   - 只做键白名单合并，不校验 `env`/`args`/`cwd`；非法值会先落盘，直到下次 `load()` 过滤才消失，期间 API 仍返回该配置。
   - 建议 patch 前复用 `add` 的校验。

3. **`mcp-config.store.patch` 用 `key in fields`**
   - 白名单本身只取已知键；若调用方传类实例而非 JSON 对象，会读到原型链上的同名属性。可改 `Object.hasOwn(fields, key)`。

4. **`trace.repository.setSpanCount` 信任调用方**
   - 注释明确“调用方负责同步”，但并发插入/收尾失败时 span_count 可能漂移；可改为 `SELECT COUNT(*)` 回写或同事务维护。

5. **`trace.repository.endTrace` 先到先得**
   - 只允许 `running → ok/error`，迟到的 error 被吞掉；属有意设计，但调用方若依赖 changes 判断需显式处理。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe20.ts`（非 ASCII 消歧） | PASS（7/7） |
| `tests/mcp-connector.test.ts` | PASS（28/28） |
| `tests/mcp-command.test.ts` | PASS（16/16） |
| `tests/mcp-first-use-approval.test.ts` | PASS（6/6） |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；mcp-tool-adapter 约 165 行） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe20.ts
cd server && node node_modules/vitest/vitest.mjs run tests/mcp-connector.test.ts tests/mcp-command.test.ts tests/mcp-first-use-approval.test.ts --reporter=dot
cd server && node ../scripts/check-file-size.mjs
```

UNEXEC：

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- 真实 MCP server 暴露中文工具名的端到端注册未跑；probe20 只测 canonical 函数。
- 32 位 FNV 的理论碰撞未构造（6 位 base36，约 2^31 空间）。

遗留项（沿用，状态不变）：

- `scripts/file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` / `RSI_AUTHOR_MODEL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。

---

## 变更文件

- 修改：`server/src/services/mcp/mcp-tool-adapter.ts`（空净化结果改用 FNV-1a 稳定哈希消歧）
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND13-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe20.ts`（可删除）

采纳边界：`server/src/services/mcp/` 不在 D1 自动采纳面，合并时需人工 promote。