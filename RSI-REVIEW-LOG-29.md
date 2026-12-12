# RSI 第二十九轮审查交付日志

> 日期：2026-12-10
> 范围：`fs.list` 的大目录读取与迭代错误处理（`server/src/tools/builtin/fs-list.tool.ts`）。
> 对抗模式：`code.review` 上游本轮返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」；probe30 5/5 通过。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

---

## P2（readdir 一次性整读致 OOM，已修）

- 位置：`fs-list.tool.ts` 的目录读取
- 发现：
  - 旧实现 `await readdir(dir, { withFileTypes: true })` 一次性返回整个目录数组；
  - `maxEntries` 检查在拿到数组之后：
    ```ts
    const dirEntries = await readdir(dir, { withFileTypes: true });
    for (const entry of dirEntries) {
      if (entries.length >= maxEntries) { complete = false; break; }
      ...
    }
    ```
  - 一个百万级条目目录会在上限生效前把全部 Dirent 装进内存，与 `fs.read` 的“先整读再截断”同因；
  - `maxEntries` 默认 200，但目录读取不受它约束。
- 处置：
  ```ts
  import { opendir, stat } from 'node:fs/promises';
  ...
  let dirHandle;
  try {
    dirHandle = await opendir(dir);
  } catch {
    continue;
  }
  try {
    for await (const entry of dirHandle) {
      if (entries.length >= maxEntries) { complete = false; break; }
      ...
    }
  } catch {
    complete = false;
  } finally {
    await dirHandle.close().catch(() => {});
  }
  ```
  - `opendir` 逐条读取，达到 `maxEntries` 立即 `break` 并关闭句柄；
  - 旧实现的全量数组不再分配。
- 验证：probe30 的 `large dir honors maxEntries`（10 条）与 `large dir marks incomplete`（`complete=false`）通过。
- 证据边界：probe30 是**行为回归**，不是内存读数；旧实现同样能返回 10 条，内存差异来自代码路径（`readdir` 全量数组 vs `opendir` 逐条）。

---

## P2（opendir 迭代中途错误抛穿，已修）

- 位置：同上
- 发现：
  - 改成 `for await (const entry of dirHandle)` 后，只包了 `finally` 关句柄，没有 `catch`；
  - 目录迭代中途 `EACCES`/设备错误会沿 handler 抛出，整个 `fs.list` 失败，已读条目全部丢失；
  - 旧 `readdir` 调用在 `try/catch` 内，中途错误不会抛穿；改造后反而丢了这层保护。
- 处置：
  ```ts
  } catch {
    // 迭代中途 IO 失败（权限/设备错误）不应让整个列表失败：标记不完整，
    // 已读到的条目仍然返回。
    complete = false;
  } finally {
    await dirHandle.close().catch(() => {});
  }
  ```
- 验证：类型检查通过；probe30 正常路径 5/5；错误注入未构造（UNEXEC）。

---

## P3（记录，未改）

1. **每条目 `stat` 串行**
   - 3000 条目目录会串行 3000 次 `stat`；
   - `maxEntries` 限制后最多 200 次（默认），仍可优化为 `Dirent` 判断 + 仅文件取 size；
   - 当前先 `stat` 再判断类型，目录也付一次 `stat`。

2. **`stat` 的 TOCTOU 与软链**
   - `Dirent.isSymbolicLink()` 之后才 `stat`；条目在两次调用之间被替换成指向沙箱外的软链时，`stat` 会跟随并泄露目标 `sizeBytes`；
   - 只泄露大小/类型，不泄露内容；
   - 可用 `lstat` 或 `open` + `fstat` 收紧，需权衡性能。

3. **递归深度硬上限 6 的提示不区分原因**
   - 深度截断与 `maxEntries` 截断都只置 `complete=false`，summary 统一“已达上限”；
   - 用户无法判断是条目太多还是目录太深；
   - 可增加 `truncatedBy: 'entries' | 'depth'` 字段。

4. **`readdir`/`opendir` 顺序未排序**
   - 依赖文件系统返回顺序；BFS 下同一层顺序不稳定；
   - 当前不承诺排序，调用方不应依赖。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe30.ts`（3000 文件 + maxEntries 10） | PASS（5/5） |
| `server/tests/behavior-fs.test.ts` | PASS（1/1） |
| `server/tests/fs-read-default-doc.test.ts` | PASS（4/4） |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；fs-list 约 143 行） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe30.ts
cd server && node node_modules/vitest/vitest.mjs run tests/behavior-fs.test.ts tests/fs-read-default-doc.test.ts --reporter=dot
cd server && node node_modules/typescript/bin/tsc --noEmit
cd server && node ../scripts/check-file-size.mjs
```

probe30 覆盖：

1. 3000 文件目录 + `maxEntries:10` 成功，返回 10 条；
2. `complete=false`；
3. 2 文件目录返回 2 条且 `complete=true`。

---

## UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- 真实百万级目录的内存峰值未测量；probe30 只验证行为。
- `opendir` 迭代中途错误注入未构造。
- 软链 TOCTOU 竞态未构造。

---

## 遗留项（沿用，状态不变）

- `scripts/file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` / `RSI_AUTHOR_MODEL` 漂移。
- `http-request` 兜底 errno 表（`ERR_UNESCAPED_CHARACTERS` 仍会落到 network+retryable）。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。
- MCP ASCII 工具名仍可能撞名（`get-issue` 与 `get issue`）。
- `mcp-config.store.patch` 未校验 `env`/`args`/`cwd` 形状。
- `ChannelRouter.getModelProbeStatus` 未接线（P3）。
- `redactSecrets` 文本过度打码、数组裸字符串（P3）。

---

## 变更文件

- 修改：`server/src/tools/builtin/fs-list.tool.ts`
  - `readdir` → `opendir` 逐条迭代
  - 达到 `maxEntries` 立即 `break` 并关闭句柄
  - 迭代中途错误 `catch` 后置 `complete=false`，已读条目保留
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND23-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe30.ts`（可删除）

采纳边界：`src/tools/` 属 D1 自动采纳面（`src/tools/`、`src/utils/`），可按 D1 流程；合并时仍需常规验证。