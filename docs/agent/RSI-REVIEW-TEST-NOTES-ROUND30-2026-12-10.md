# RSI 审查 · 第三十六轮测试运行备注（2026-12-10）

范围：批次写回滚快照（`server/src/services/tools/file-batch.ts`）从“只覆盖文件”扩展到“文件 + 目录 + 软链”。
修复项：`collectWriteSnapshots` 只收集 `kind === 'file'` 的效果项，`fs.write delete/purge` 目录后同批失败时无法恢复目录内容（第二十一轮记录的 P2）。

## 1. 一次性对抗探针 probe37

- 文件：`tmp/rsi-probe37.ts`（一次性，可删）
- 运行：`cd server && node --import tsx ../tmp/rsi-probe37.ts`
- 覆盖：
  1. 已存在目录（含子目录、空目录、文件）整体删除后回滚，目录/空目录/文件内容全部恢复；
  2. 原本不存在的目录被创建后回滚，整棵新目录被删除；
  3. 已存在文件被覆盖后回滚，内容恢复（原实现已支持的回归项）；
  4. 目录内软链在平台允许时恢复（Windows 无权限则打印 SKIP）。
- 预期：全部 ok，exit 0。
- 实跑：
  ```
  ok deleted dir restored
  ok file content restored
  ok nested content restored
  ok empty dir restored
  ok created dir removed on rollback
  ok overwritten file restored
  ok symlink restored
  probe37: 7/7 passed
  ```
- 证据边界：旧实现在第 1 组只会把目录当作非文件跳过，`dirSnapshots` 为空，回滚后目录不会恢复；本轮未回退源码复跑旧分数，probe37 为新增行为断言。软链用例在本机实际执行（未 SKIP）。

## 2. 回归用例

| 文件 | 结果 |
|---|---|
| `server/tests/self-upgrade/file-batch-atomicity.test.ts` | 2/2 PASS |
| `server/tests/executor.service.test.ts` | 9/9 PASS |
| `server/tests/code-review/merge.service.test.ts` | 6/6 PASS |
| `server/tests/fullstack-adapt/merge-atomicity.test.ts` | 6/6 PASS |

运行方式：`test.run`，`root=server`，超时 120s。

## 3. 静态闸门

- `cd server && node node_modules/typescript/bin/tsc --noEmit`：exit 0，0 error。
- `cd server && node ../scripts/check-file-size.mjs`：943/943 达标、0 越线（`file-batch.ts` 110 行）。
- `code.review` 本轮对 `server/src/services/memory`（1 条）、`server/src/utils`（11 条）、`server/src/services/code-review`（11 条）均为圈复杂度与敏感字面量误报，无新逻辑缺陷；报告 `aba3e3a5-ad22-4fc0-b9bf-6b6dd5b6c804`、`2b8fb384-04bc-4a86-af00-22fbb7e0b550`、`e8267e88-6eb8-4898-a4ee-5920d7e0e32e`。

## 4. 未执行（UNEXEC）

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- 真实“大批次删除巨型目录 + 中途失败”的端到端回滚未构造；probe37 覆盖目录/文件/软链语义。
- 目录快照对超大目录会递归读入全部文件内容（只用于失败回滚，成功路径不读），内存峰值未测量。
- `.tsx` 组件用例仍受 React 19 `act is not a function` 影响。