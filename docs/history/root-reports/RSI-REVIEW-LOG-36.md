# RSI 自我递归对抗审查 · 第三十六轮

日期：2026-12-10
审查面：批次写回滚快照（`server/src/services/tools/file-batch.ts`）
对抗方式：`code.review`（本轮恢复可用）+ 静态闸门 + 可执行探针
改动文件：`server/src/services/tools/file-batch.ts`

---

## 一、P2：批次快照不覆盖目录删除，回滚丢失目录内容

### 现象

旧实现只收集 `kind === 'file'` 的效果项：

```ts
for (const effect of item.verdict.effect?.items ?? []) {
  if (effect.kind !== 'file') continue;
  paths.add(path.isAbsolute(effect.path) ? effect.path : path.resolve(sandboxRoot, effect.path));
}
```

`fs.write` 的 `delete` / `purge` 对目录产生的效果项是 `{ kind: 'dir', path }`，被整条跳过；`collectWriteSnapshots` 返回空快照。同批后续操作失败时，`restoreWriteSnapshots` 没有目录、子文件、空目录的任何记录，删除不可逆转。

该问题在第二十一轮已记录为“未改（记录）”，本轮补齐。

### 修复语义

`FileSnapshot` 扩展为三类：

```ts
export type FileSnapshot =
  | { kind: 'file'; absolutePath: string; content: Buffer | null }
  | { kind: 'dir'; absolutePath: string; existed: boolean }
  | { kind: 'symlink'; absolutePath: string; target: string };
```

- `collectWriteSnapshots` 接受 `kind === 'file' | 'dir'`，用 `lstat` 判断真实类型；
- 目录递归展开（子目录、空目录、文件、软链），`seen` 去重；
- 不存在目标按 `expectedKind` 记录为“缺失目录/缺失文件”；
- 软链记录 `readlink` 目标，避免恢复成普通文件；
- `restoreWriteSnapshots` 分三段：
  1. 原有目录按路径长度升序 `mkdir -p`（父→子）；
  2. 文件/软链逆序恢复；`content === null` 用 `rm force recursive` 删除新增文件；
  3. 原本不存在的目录按路径长度降序递归删除（子→父）。

### 关键代码

```ts
async function snapshotPath(
  absolutePath: string,
  expectedKind: string,
  seen: Set<string>,
  snapshots: FileSnapshot[],
): Promise<void> {
  if (seen.has(absolutePath)) return;
  seen.add(absolutePath);
  let info;
  try {
    info = await lstat(absolutePath);
  } catch {
    snapshots.push(expectedKind === 'dir'
      ? { kind: 'dir', absolutePath, existed: false }
      : { kind: 'file', absolutePath, content: null });
    return;
  }
  if (info.isSymbolicLink()) {
    try {
      snapshots.push({ kind: 'symlink', absolutePath, target: await readlink(absolutePath) });
    } catch {
      snapshots.push({ kind: 'file', absolutePath, content: null });
    }
    return;
  }
  if (info.isDirectory()) {
    snapshots.push({ kind: 'dir', absolutePath, existed: true });
    let entries;
    try {
      entries = await readdir(absolutePath, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      await snapshotPath(path.join(absolutePath, entry.name), entry.isDirectory() ? 'dir' : 'file', seen, snapshots);
    }
    return;
  }
  try {
    snapshots.push({ kind: 'file', absolutePath, content: await readFile(absolutePath) });
  } catch {
    snapshots.push({ kind: 'file', absolutePath, content: null });
  }
}
```

```ts
export async function restoreWriteSnapshots(snapshots: FileSnapshot[]): Promise<number> {
  let restored = 0;
  const byDepth = (a: FileSnapshot, b: FileSnapshot): number => a.absolutePath.length - b.absolutePath.length;

  for (const snapshot of snapshots.filter((s) => s.kind === 'dir' && s.existed).sort(byDepth)) {
    try {
      await mkdir(snapshot.absolutePath, { recursive: true });
      restored += 1;
    } catch { /* 单条失败不阻断其它文件 */ }
  }
  for (const snapshot of [...snapshots].reverse()) {
    try {
      if (snapshot.kind === 'dir') continue;
      if (snapshot.kind === 'symlink') {
        await rm(snapshot.absolutePath, { force: true, recursive: true });
        await symlink(snapshot.target, snapshot.absolutePath);
      } else if (snapshot.content === null) {
        await rm(snapshot.absolutePath, { force: true, recursive: true });
      } else {
        await mkdir(path.dirname(snapshot.absolutePath), { recursive: true });
        await writeFile(snapshot.absolutePath, snapshot.content);
      }
      restored += 1;
    } catch { /* 同上 */ }
  }
  for (const snapshot of snapshots.filter((s) => s.kind === 'dir' && !s.existed).sort((a, b) => b.absolutePath.length - a.absolutePath.length)) {
    try {
      await rm(snapshot.absolutePath, { force: true, recursive: true });
      restored += 1;
    } catch { /* 同上 */ }
  }
  return restored;
}
```

文件保持 **110 行**（无行数棘轮压力）。

---

## 二、P3（记录，未改）

| 位置 | 发现 | 说明 |
|---|---|---|
| `file-batch.ts:snapshotPath` | 目录快照递归读入整棵目录的文件内容；只用于失败回滚，成功路径不读，但巨型目录有内存峰值 | 可改限额或只记 metadata，需产品确认回滚粒度 |
| `file-batch.ts:restoreWriteSnapshots` | 单条恢复失败被吞掉，只返回成功计数；调用方 summary 不区分哪个路径失败 | 可返回 `{ restored, failed[] }` |
| `file-batch.ts:symlink` | 软链恢复在 Windows 需权限，失败被 catch 吞掉；本机 probe 实际执行成功 | 记录 |
| `server/src/services/memory/retention-policy.ts:56` | `selectRetained` 圈复杂度 13 超阈值 10 | `code.review` 只报复杂度，无行为缺陷 |
| `server/src/utils/json-repair.ts:19` | `repairJson` 圈复杂度 15；截断在字符串中间仍保守失败 | 属增强，不是缺陷 |
| `server/src/utils/approval-secret.ts:4` | `code.review` 把 `%APPDATA%/CodeLens/approval-secret.key` 报成“硬编码敏感路径” | **误报**：默认路径，不是凭证 |
| `server/src/services/code-review/*` | `code.review` 把 `eval()` 正则检测代码本身报成“代码注入” | **误报**：检测规则，非执行点 |
| `server/.env` | `DEEP_ASSESSOR_BASE_URL` 与源码默认值不一致 | 环境漂移，未改 |
| `scripts/file-size-baseline.json` | `ssrf-guard.ts` 已 ≤300 行仍在豁免清单 | 需 `attribution=human` 重锚，未改 |

---

## 三、验证证据

### 1. 一次性对抗探针 `tmp/rsi-probe37.ts`

运行：

```bash
cd server && node --import tsx ../tmp/rsi-probe37.ts
```

覆盖与实跑：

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

退出码 0。软链用例在本机实际执行（未 SKIP）。

证据边界：旧实现下目录效果项被 `kind !== 'file'` 跳过，`dirSnapshots` 为空，回滚后目录不会恢复；本轮未回退源码复跑旧分数，probe37 为新增行为断言。

### 2. 回归用例

| 文件 | 结果 |
|---|---|
| `server/tests/self-upgrade/file-batch-atomicity.test.ts` | 2/2 PASS |
| `server/tests/executor.service.test.ts` | 9/9 PASS |
| `server/tests/code-review/merge.service.test.ts` | 6/6 PASS |
| `server/tests/fullstack-adapt/merge-atomicity.test.ts` | 6/6 PASS |

运行方式：`test.run`，`root=server`，超时 120s。

### 3. 静态闸门

- `cd server && node node_modules/typescript/bin/tsc --noEmit`：exit 0，0 error。
- `cd server && node ../scripts/check-file-size.mjs`：943/943 达标、0 越线（`file-batch.ts` 110 行）。
- `code.review`：
  - `server/src/services/memory`：1 条（`selectRetained` 圈复杂度 13），报告 `aba3e3a5-ad22-4fc0-b9bf-6b6dd5b6c804`；
  - `server/src/utils`：11 条（敏感路径字面量与圈复杂度），报告 `2b8fb384-04bc-4a86-af00-22fbb7e0b550`；
  - `server/src/services/code-review`：11 条（圈复杂度 + `eval()` 检测规则误报），报告 `e8267e88-6eb8-4898-a4ee-5920d7e0e32e`；
  - 逐条核对未发现新的逻辑/安全缺陷。

### 4. 未执行（UNEXEC，不折算为通过）

- 全量 `npm run test:acceptance`。
- client 全量 57 文件。
- `scripts/e2e.sh`。
- 真实“大批次删除巨型目录 + 中途失败”的端到端回滚；probe37 覆盖目录/文件/软链语义。
- 目录快照在超大树上的内存峰值。
- `.tsx` 组件用例仍受本运行态 React 19 `act is not a function` 影响。

---

## 四、结论

- 修复：批次快照从“只覆盖文件”扩展为“文件 + 目录树 + 软链”，回滚按“重建原目录 → 恢复文件/软链 → 删除新增目录”三段执行。
- 证据：probe37 7/7；file-batch-atomicity 2/2、executor 9/9、merge.service 6/6、merge-atomicity 6/6；server typecheck 0 error；行数闸 943/943；`code.review` 23 条均为复杂度/敏感清单误报。
- 未改任何 `tests/` 文件；`tmp/rsi-probe37.ts` 为一次性探针，可删除。
- 全量验收与 E2E 仍为 UNEXEC，不能视为通过。