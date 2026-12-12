# RSI 第十四轮审查交付日志

> 日期：2026-12-10
> 范围：artifacts 服务（`server/src/services/artifacts/artifact.service.ts`）与 tool-result 仓储类型（`server/src/services/memory/tool-result.repository.ts`）。
> 对抗模式：`code.review` 本轮恢复（HTTP 200），报告 `ec6c5d7d-6f82-4673-8e61-35b35384e57d`，共 8 条问题；逐条核对后修复 2 条安全 P1、1 条类型 P2、1 条死代码 P3。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

---

## P1（artifact 读取安全，已修）

### P1-1 先读整文件再判大小 → OOM

- 位置：`artifact.service.ts` 的 `get`
- 发现：旧实现：
  ```ts
  const buf = await readFile(abs);
  if (buf.byteLength > MAX_ARTIFACT_READ_BYTES) throw new ArtifactTooLargeError(...);
  ```
  20MB 上限在 `readFile` **之后**才检查；超大 artifact 或短时间内被替换成大文件时，内容已完整进内存，上限形同虚设，仍可能 OOM/拖死进程。
- 处置：`open` + `handle.stat()` 先判大小，再按 `st.size` 分配缓冲区做有界读：
  ```ts
  const handle = await open(abs, 'r');
  const st = await handle.stat();
  if (!st.isFile()) throw new ArtifactNotFoundError(...);
  if (st.size > MAX_ARTIFACT_READ_BYTES) throw new ArtifactTooLargeError(...);
  const buf = Buffer.allocUnsafe(st.size);
  const { bytesRead } = await handle.read(buf, 0, st.size, 0);
  ```
  `finally` 确保 `handle.close()`；读取字节数按 `bytesRead` 记录，文件缩短时不越界。
- 验证：probe13 —— `MAX+1` 文件抛 `ArtifactTooLargeError`，且未分配 `MAX+1` 缓冲区。

### P1-2 词法路径检查漏符号链接逃逸

- 位置：`artifact.service.ts` 的 `resolveWithinSandbox`
- 发现：旧实现只做：
  ```ts
  const root = path.resolve(this.sandboxRoot);
  const abs = path.resolve(root, relPath);
  if (abs !== root && !abs.startsWith(root + path.sep)) throw ...;
  return abs;
  ```
  `root/.artifacts/link.json -> /outside/secret` 词法上仍在根内，`readFile` 跟随链接读出沙箱外内容；DB 的 `artifact_path` 虽然是服务端写入的，但 `.artifacts` 目录对 Agent 可写，存在替换为 symlink 的路径。
- 处置：词法检查后再 `realpath(abs)`，最终目标越界同样抛 `ArtifactPathEscapeError`：
  ```ts
  const root = await realpath(path.resolve(this.sandboxRoot));
  const abs = path.resolve(root, relPath);
  if (abs !== root && !abs.startsWith(root + path.sep)) throw ...;
  const real = await realpath(abs);
  if (real !== root && !real.startsWith(root + path.sep)) throw ...;
  return real;
  ```
  `get` 对 `realpath` 的 ENOENT 统一映射 NotFound，对 Escape 原样抛出。
- 验证：probe13 在宿主上实际创建了 symlink（未打印 SKIP），读取被 `ArtifactPathEscapeError` 拒绝。

---

## P2（tool-result 仓储类型，已修）

### 交叉类型断言改为显式 join 类型

- 位置：`server/src/services/memory/tool-result.repository.ts`
- 发现：`listBySession` / `getByIdInSession` 返回 `ToolResultRow & { tool_name: string; call_id: string }`。交叉类型只是断言，SQL 是否 JOIN 出两列完全靠调用方相信；`toSummary` 又用 `?? ''` 兜底 `artifact_path`，形成“看似需要兜底”的死代码。
- 处置：
  ```ts
  export interface ToolResultWithToolRow extends ToolResultRow {
    tool_name: string;
    call_id: string;
  }
  ```
  两个方法统一返回 `ToolResultWithToolRow`；`ArtifactService` 用类型守卫收窄：
  ```ts
  type ArtifactRow = ToolResultWithToolRow & { artifact_path: string };
  function hasArtifact(row: ToolResultWithToolRow): row is ArtifactRow {
    return row.artifact_path !== null && row.artifact_path !== '';
  }
  ```
  `list` 改为 `.filter(hasArtifact).map(toSummary)`，`toSummary` 只接受 `ArtifactRow`，删除 `?? ''`。
- 验证：server `tsc --noEmit` 0 error；probe13 正常读取/列表字段未回归（probe 直接走 `get`）。

---

## P3（记录，未改）

1. **`ArtifactNotFoundError` 丢失原始 cause**
   - `get` 的 catch 把 ENOENT/EACCES/EISDIR 统一改写成 NotFound 文案，排障时看不到底层原因。建议 `super(message, { cause })`，需确认日志序列化与前端错误映射。

2. **artifact controller 的 400/404/413 映射未做端到端验证**
   - service 抛三类错误，HTTP 层映射本轮未测；已列入 UNEXEC。

3. **空文件读取边界**
   - `Buffer.allocUnsafe(0)` + `handle.read(buf, 0, 0, 0)` 依赖 Node 实现；当前返回空串正确。可加空文件分支，非缺陷。

4. **`hasArtifact` 只按 `artifact_path` 非空判断**
   - 不校验 `artifact_path` 是否位于 `.artifacts/` 前缀；路径安全由 `resolveWithinSandbox` 兜底。若未来允许更多 artifact 目录，需同步放宽前缀校验。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `code.review`（artifacts 目录，对抗模式） | HTTP 200，8 条问题；报告 `ec6c5d7d-6f82-4673-8e61-35b35384e57d` |
| `tmp/rsi-probe13.ts`（正常/越界/缺失/超限/symlink） | PASS（5/5；symlink 用例实际执行） |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；artifact.service 168 行、tool-result.repository 95 行） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe13.ts
cd server && npx tsc --noEmit
cd server && node ../scripts/check-file-size.mjs
```

UNEXEC：

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- artifact controller 的 HTTP 400/404/413 映射未做端到端验证。
- `server/tests` 下无 `*artifact*` 专用用例（glob 命中 0）；probe13 为补位证据，建议后续把「超限先判大小」「symlink 逃逸」固化为正式用例（测试属人所有，未改）。

遗留项（沿用，状态不变）：

- `scripts/file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。

---

## 变更文件

- 修改：`server/src/services/artifacts/artifact.service.ts`（open+fstat 有界读、realpath 校验、类型守卫）
- 修改：`server/src/services/memory/tool-result.repository.ts`（显式 `ToolResultWithToolRow`）
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND8-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe13.ts`（可删除）

采纳边界：`server/src/services/artifacts/`、`server/src/services/memory/` 均不在 D1 自动采纳面，合并时需人工 promote。