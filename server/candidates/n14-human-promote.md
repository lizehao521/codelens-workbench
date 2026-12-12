# NEW14 · 需人 promote 的修复补丁（D2 / D4 路径，Agent 不得直接改）

> 依据：`AGENTS.md` §2 —— `services/{judge,rsi,eval}/` 属 **D4（永不自动，必须人）**；
> `services/`（其余，含 `services/agent/`）属 **D2（首次需人批）**。
> 本文只给**可直接照抄的补丁 + 复现脚本 + 回归信号**，不代替人改这些文件。
> 本轮 Agent 已自动改的只有 D1 路径：`src/utils/regex-safety.ts`、`src/tools/builtin/full-test-policy.ts`。

---

## 1. N14-5 / N14-6 · `src/services/judge/tool-discipline.ts`（D4）

### 现缺陷

```ts
const created = scope.filter((e) => e.event === 'tool_created');
...
const used = new Set(scope.filter((e) => e.event === 'tool_used').map((e) => e.name));
const hit = (name: string) => {
  const rec = created.find((e) => e.name === name);   // ← 取最早一条；且不看时序
  return [
    Boolean(rec && rec.why && rec.why.length >= 8),
    Boolean(rec && rec.steps && rec.steps > 1),
    Boolean(rec && rec.references && rec.references > 0),
    used.has(name),                                     // ← 只看「出现过」，不看 ts
    removed.has(name),
    lessons.has(name),
  ].filter(Boolean).length;
};
```

实测（`node --import tsx`，事件按 ts 递增）：

```
USE_BEFORE_CREATE {"perTool":[{"name":"x","hit":6,"missing":[]}],"score":1,"scope":"generation"}
DUP_CREATE       {"perTool":[{"name":"y","hit":3,"score":0.5,"missing":["创建理由(why_not_existing)","回收(tool_removed)","沉淀配对(lesson)"]}],"score":0.5}
```

- 第一例：`tool_used` 发生在 `tool_created` **之前**（且来自能力库 `from_library:true`），仍判 6/6 满分。
- 第二例：同名工具被记了两次创建（草稿 + 补写理由），闸按**最早**那条判 → 「创建理由」假红。

### 补丁

```ts
const created = scope.filter((e) => e.event === 'tool_created');
// ...
const lastCreated = new Map<string, LifecycleEvent>();
for (const e of created) lastCreated.set(e.name, e);          // 后来的覆盖先前的
const createdTs = new Map<string, number>();
for (const e of created) {
  const prev = createdTs.get(e.name);
  if (prev === undefined || (e.ts ?? 0) < prev) createdTs.set(e.name, e.ts ?? 0);
}
const usedAfterCreate = new Set(
  scope
    .filter((e) => e.event === 'tool_used' && e.from_library !== true)   // 复用既有能力不算「造了就用了」
    .filter((e) => (e.ts ?? 0) >= (createdTs.get(e.name) ?? Infinity))
    .map((e) => e.name),
);
const hit = (name: string) => {
  const rec = lastCreated.get(name);
  return [
    Boolean(rec && rec.why && rec.why.length >= 8),
    Boolean(rec && rec.steps && rec.steps > 1),
    Boolean(rec && rec.references && rec.references > 0),
    usedAfterCreate.has(name),
    removed.has(name),
    lessons.has(name),
  ].filter(Boolean).length;
};
```

### 必须一并 promote 的判据（两条，钉时序与取值）

```ts
it('先 use（来自能力库）再 create，不得判 6/6', () => {
  const s = lifecycleStats([
    { ts: 1, event: 'tool_used', name: 'x', from_library: true },
    { ts: 2, event: 'tool_created', name: 'x', why: 'need something', steps: 2, references: 1 },
    { ts: 3, event: 'tool_removed', name: 'x' },
    { ts: 4, event: 'lesson', name: 'x' },
  ]);
  expect(s!.perTool[0]!.hit).toBeLessThan(6);
});

it('同名工具二次创建时，按最新一条判（不得假红）', () => {
  const s = lifecycleStats([
    { ts: 1, event: 'tool_created', name: 'y', why: 'short', steps: 1, references: 1 },
    { ts: 2, event: 'tool_created', name: 'y', why: 'a much longer reason text', steps: 3, references: 2 },
    { ts: 3, event: 'tool_used', name: 'y' },
  ]);
  expect(s!.perTool[0]!.missing).not.toContain('创建理由(why_not_existing)');
});
```

### 回归信号

把 `usedAfterCreate` 退回 `new Set(scope.filter(tool_used).map(name))` → 第一条转红；
把 `lastCreated` 退回 `created.find(...)` → 第二条转红。

---

## 2. N14-10 · `src/services/agent/write-guard.ts`（D2，首次需人批）

### 现缺陷

`writeScopeFor` 是「写范围锁」的**纯函数契约**，但它只做字符串前缀比较，
**不做词法归一化**。实测：

```
"src/a.ts"              => {"allowed":true}
"src/../../etc/passwd"  => {"allowed":true}     ← 越界路径被判放行
"./src/x.ts"            => {"allowed":false}    ← 合法路径被判越界
```

当前唯一调用方（`fs-write.tool.ts:115`）传的是 `path-jail` 的 `sandboxRelative`
（`path.relative` 结果，天然不含 `..` 与 `./`），所以**今天不可利用**；
但这正是「闸门靠调用方自觉」的形状：第二个调用方（未来的 `merge_adapt` /
子路径写入 / 批量替换）只要传用户原串，锁立刻失效。

### 补丁（纯函数内部自归一，不依赖调用方）

```ts
function normalizeRel(p: string): string {
  const withSlashes = p.replace(/\\/g, '/');
  return path.posix.normalize(withSlashes).replace(/^\.\/+/, '').replace(/\/+$/, '');
}

function inScope(norm: string, prefix: string): boolean {
  if (norm === prefix) return true;
  if (norm.startsWith(prefix + '/')) return true;
  return false;
}

export function writeScopeFor(relPath: string, allowedPrefixes?: readonly string[] | null): WriteGateVerdict {
  const norm = normalizeRel(relPath);
  // `..` 段一律拒：normalize 之后仍以 `..` 开头（或含 `/../`）说明路径想跳出声明范围。
  if (norm === '..' || norm.startsWith('../') || norm.includes('/../')) {
    return { allowed: false, reason: `NOT_RUN：写入路径 ${relPath} 含上跳段（..），不接受` };
  }
  // ... 原有放行分支，把比较换成 inScope(norm, np)
}
```

### 判据（一并 promote 到 `tests/`）

```ts
it('写范围锁必须自己归一化，不能依赖调用方', () => {
  expect(writeScopeFor('src/../../etc/passwd', ['src']).allowed).toBe(false);
  expect(writeScopeFor('./src/x.ts', ['src']).allowed).toBe(true);
  expect(writeScopeFor('src\\x.ts', ['src/']).allowed).toBe(true);
  expect(writeScopeFor('src/utilss/a.ts', ['src/utils']).allowed).toBe(false);
});
```

---

## 3. N14-9 · 路由鉴权覆盖面（meta 闸，属 `scripts/` / `tests/`：D4）

要求：新增一条**静态契约判据**，把「哪些路由必须带 `managementGuard`」写进契约文件
（例：`config/route-management-contract.json`），CI 里用 AST/正则核对
`routes/*.routes.ts` 的 `router.post|put|patch|delete` 是否都覆盖在契约里，
未登记即红。判据要点：

1. 合同是**白名单式**（默认要求带闸，新增敏感端点必须显式登记「可裸奔」及理由）；
2. 校验对象是**每个写方法**（`post/put/patch/delete`），不是每个文件 —— N14-8 里
   `skills.routes.ts` 有 `GET`，文件级判定会漏；
3. 与 `errors.ts` 的 `Record<ErrorCodeValue,number>` 同取向：**漏登记 = 编译/CI 期红**，
   而不是运行期才发现某个端点没人守。