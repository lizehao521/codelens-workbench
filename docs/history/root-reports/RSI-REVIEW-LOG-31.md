# RSI 第三十一轮审查交付日志

> 日期：2026-12-10
> 范围：`fs.read` 目录模式的读取边界（`server/src/tools/builtin/fs-read.tool.ts`）。
> 对抗模式：`code.review` 上游本轮返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」；probe32 5/5 通过。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

---

## P2（readdir 全量读取后再 slice，已修）

- 位置：`fs-read.tool.ts` 的目录分支
- 发现：
  - 旧实现：
    ```ts
    const { readdir } = await import('node:fs/promises');
    const entries = await readdir(jail.absolutePath);
    const glob = args.glob === undefined ? null : String(args.glob);
    const re = glob ? globToRegExp(glob) : null;
    const names = (re ? entries.filter((name) => re.test(name)) : entries).slice(0, 200);
    ```
  - `readdir` 一次性返回全部名字，`slice(0, 200)` 在拿到完整数组之后；
  - 1500/百万级条目目录会在 200 条上限生效前把整个数组装进内存；
  - 与第二十九轮 `fs.list`、第二十六轮 `fs.read` 文件前缀同因。
- 处置：
  ```ts
  import { open, opendir, readFile, stat } from 'node:fs/promises';
  ...
  const dirHandle = await opendir(jail.absolutePath);
  const glob = args.glob === undefined ? null : String(args.glob);
  const re = glob ? globToRegExp(glob) : null;
  let total = 0;
  const names: string[] = [];
  try {
    for await (const entry of dirHandle) {
      total += 1;
      if ((re === null || re.test(entry.name)) && names.length < 200) names.push(entry.name);
    }
  } finally {
    await dirHandle.close().catch(() => {});
  }
  return {
    ok: true,
    summary: `目录 ${jail.sandboxRelative} 含 ${total} 项${glob ? `，glob 命中 ${names.length} 项` : ''}`,
    data: { kind: 'directory', path: jail.sandboxRelative, entries: names, total },
  };
  ```
  - `opendir` 逐条迭代，只保留前 200 个命中；
  - `total` 逐条计数，保持原有契约；
  - 内存与 `maxEntries`/200 上限解耦。
- 验证：probe32 的 `large dir returns at most 200 entries`、`large dir reports true total` 通过。
- 证据边界：probe32 是**行为回归**，不是内存读数；旧实现同样返回 5/5，内存差异来自代码路径（`readdir` 全量数组 vs `opendir` 逐条）。

---

## P3（记录，未改）

1. **迭代中途错误仍会抛穿**
   - `fs.read` 目录分支只包了 `finally` 关句柄，没有 `catch`；
   - 目录迭代中途 `EACCES`/设备错误会让整个工具失败；
   - 旧 `readdir` 也未捕获同样错误，属既有行为，不是本轮回归；
   - 可像 `fs.list` 一样 `catch` 后返回已读条目并标记不完整。

2. **summary 的“glob 命中 N 项”是截断后的数量**
   - `names` 最多 200，summary 用 `names.length`；
   - 命中超过 200 时显示 200，而 `total` 是全部条目数；
   - 旧实现同样如此；
   - 可增加 `matchedTotal` 字段区分。

3. **目录仍需遍历全部条目才能得到 total**
   - 内存有界，CPU 仍与条目数线性；
   - 若 total 不需要精确，可在 200 条后停止，但会改变契约。

4. **目录顺序不稳定**
   - `opendir` 依赖文件系统顺序；
   - 不承诺排序，调用方不应依赖。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe32.ts`（1500 文件 + 200 上限） | PASS（5/5） |
| `server/tests/fs-read-default-doc.test.ts` | PASS（4/4） |
| `server/tests/behavior-fs.test.ts` | PASS（1/1） |
| `server/tests/self-upgrade/fs-read-observation.test.ts` | PASS（7/7） |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；fs-read 约 278 行） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe32.ts
cd server && node node_modules/vitest/vitest.mjs run \
  tests/fs-read-default-doc.test.ts tests/behavior-fs.test.ts \
  tests/self-upgrade/fs-read-observation.test.ts --reporter=dot
cd server && node node_modules/typescript/bin/tsc --noEmit
cd server && node ../scripts/check-file-size.mjs
```

probe32 覆盖：

1. 1500 文件目录成功，`kind:'directory'`；
2. 返回条目数恰好 200；
3. `total === 1500`（不是 200）；
4. `glob:'*.md'` 只返回 `b.md`；
5. 2 文件目录返回 2 条且 `total===2`。

---

## UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- 真实百万级目录内存峰值未测量；probe32 只验证行为。
- 目录迭代中途错误注入未构造。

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

- 修改：`server/src/tools/builtin/fs-read.tool.ts`
  - 静态导入 `opendir`
  - 目录分支从 `readdir` 全量 + `slice(200)` 改为 `opendir` 逐条迭代
  - 保留精确 `total` 与前 200 条命中
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND25-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe32.ts`（可删除）

采纳边界：`src/tools/` 属 D1 自动采纳面（`src/tools/`、`src/utils/`），可按 D1 流程；合并时仍需常规验证。