# RSI 第九轮审查交付日志

> 日期：2026-12-10
> 范围：上一轮未覆盖的写入面与授权并发边界 —— `fs-write` 的 rename 目标、`security-gateway` 的敏感路径准入、`sandbox-grant` 的待决请求复用、`file-batch` 的快照覆盖。
> 对抗模式：`code.review` 上游仍为 HTTP 503（CodeArts 临时凭据过期），本轮采用「静态闸门 + 分层深读 + 可执行探针」的自递归对抗；三个探针共 11 条断言全部通过。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

---

## P1（写入面绕过，已修）

### P1-1 `fs-write` rename 绕过写范围锁

- 位置：`server/src/tools/builtin/fs-write.tool.ts`（rename 分支）
- 发现：`writeScope` 只校验 `jail.sandboxRelative`（源路径），`newPath` 解析成 `newJail` 后**从未过 `writeScopeFor`**。当 `writeScope.allow = ['src/a']` 时，`rename src/a/x.txt → outside/x.txt` 可以把授权范围内的文件移到范围外，凭空绕过 scope lock；`overwrite` 会被拒，rename 却能成功。
- 处置：在 `newJail` 解析成功、git 执行面检查之前追加目标范围校验：
  ```ts
  if (ctx.writeScope) {
    const targetScope = writeScopeFor(newJail.sandboxRelative, ctx.writeScope.allow);
    if (!targetScope.allowed) return gateRejectionOutcome(targetScope.reason);
  }
  ```
- 验证：`tmp/rsi-probe3.ts` 5/5 —— 范围外 rename 返回 `WRITE_GATE_CLOSED`、源文件原位、目标未创建；范围内 rename 成功。
- 约束：文件 336 行，仍低于基线 ceiling 352；`check:file-size` PASS。

### P1-2 `security-gateway` rename 绕过敏感路径拒绝

- 位置：`server/src/services/tools/security-gateway.ts`（`runGateway` 文件路径段）
- 发现：gateway 只对 `data.path` 做 `outsideSandbox && isSensitivePath`。源文件位于授权目录、目标为同目录 `.env`/密钥时，`overwrite` 会被拒，`rename` 却能覆盖 —— 例如 `rename granted/src.txt → granted/.env`，把凭证文件换掉。
- 处置：rename 的 `newPath` 单独过沙箱与敏感路径检查：
  ```ts
  if (def.name === 'fs.write' && data.operation === 'rename' && typeof data.newPath === 'string') {
    const targetJail = resolveInSandbox(ctx.sandboxRoot, data.newPath, true, ctx.allowedDirs);
    if (!targetJail.ok) return { ok: false, code: 'SECURITY_DENIED', message: `rename 目标被沙箱策略拒绝：${targetJail.message}` };
    if (outsideSandbox(ctx.sandboxRoot, targetJail.absolutePath) && isSensitivePath(targetJail.absolutePath)) {
      return { ok: false, code: 'SECURITY_DENIED', message: `敏感路径（凭证/密钥/浏览器配置）拒绝作为 rename 目标：${targetJail.absolutePath}` };
    }
  }
  ```
- 验证：`tmp/rsi-probe4.ts` 3/3 —— 授权目录内 `src.txt → .env` 被 `SECURITY_DENIED`；工作区内 `sub/.env` 放行（只收紧工作区之外）。
- 约束：文件 290 行，仍低于 300 上限。

---

## P2（并发 / 回滚边界）

### P2-1 `sandbox-grant` 复用待决授权忽略 AbortSignal（已修）

- 位置：`server/src/services/tools/sandbox-grant.service.ts`（`requireGrant` 的 pending 复用分支）
- 发现：同一会话对同一目录第二次 `requireGrant` 时，只把 resolve 挂到 pending 的闭包链上；复用者既不在 `pending` 表，也没有挂自己的 abort 监听。第二个调用方会话中止时，它会一直挂到第一个调用方的 120s 超时。
- 处置：复用分支新增独立 `settle` 与 abort 监听；abort 即 `deny`，并从 signal 上移除监听；原 pending 仍保持到 `decide`/超时。
- 验证：`tmp/rsi-probe5.ts` 3/3 —— 第二个复用者 abort 后 150ms 内得到 `deny`，第一个仍 pending，`decide(false)` 后结算为 `deny`。
- 约束：文件 240 行；pending 链仍是闭包式，长链结算为 O(n)（见 P3）。

### P2-2 `file-batch` 目录删除快照缺失（未修，记录）

- 位置：`server/src/services/tools/file-batch.ts`
- 发现：`collectWriteSnapshots` 只收集 `effect.kind === 'file'` 的路径；`fs.write delete/purge` 目录时，目录内文件不会被快照。同批后续失败时，`restoreWriteSnapshots` 只能恢复文件，无法恢复被递归删除的目录内容。
- 现状：`tests/self-upgrade/file-batch-atomicity.test.ts` 只覆盖文件级原子性；该缺口不在现有用例断言内。
- 未改原因：修复需递归枚举目录（含 symlink 边界与性能上限），属独立设计项；本轮不扩大写入面改动。

---

## P3（记录，未改）

1. **`assessRisk` 对 rename 目标解析失败仍报 medium/soft**
   - 位置：`security-gateway.assessRisk`
   - `newPath` 解析失败时仍按 `medium/soft` 报价，真正的拒绝发生在 `runGateway` 后半段；审批界面可能先展示低风险再被拒。建议 assessRisk 与 runGateway 共用同一 target jail 结果，避免“报价”和“裁决”两套事实。

2. **`writeScopeFor` Windows 大小写敏感**
   - 位置：`server/src/services/agent/write-guard.ts`
   - Windows 文件系统大小写不敏感，前缀 `src/utils` 不匹配 `src/Utils/...`。只会误拒、不会放行，安全侧可接受；若统一 `toLowerCase` 需同步改契约与用例。

3. **`sandbox-grant` pending resolve 链 O(n)**
   - 位置：`sandbox-grant.service.ts` 的 `item.resolve = (d) => { prev(d); settle(d); }`
   - 多个复用者按闭包链式包装，结算时逐层调用；当前单会话并发有限，未构成实际延迟。可改为 `Set<resolve>` 一次性广播。

4. **`file-batch` symlink 快照跟随目标**
   - `stat`/`readFile` 跟随 symlink；若批次覆盖的是链接本身，恢复会写回链接目标而非重建链接。属低概率边界，建议恢复时用 `lstat` 区分。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe3.ts`（rename 范围锁） | PASS（5/5） |
| `tmp/rsi-probe4.ts`（rename 敏感目标） | PASS（3/3） |
| `tmp/rsi-probe5.ts`（授权复用 abort） | PASS（3/3） |
| `tests/security-gateway.test.ts` | PASS（10/10） |
| `tests/plan-write-integration.test.ts` | PASS（10/10） |
| `tests/sandbox-attack.test.ts` | PASS（5/5） |
| `tests/sandbox-grants.test.ts` | PASS（6/6） |
| `tests/fs-write-git-guard.test.ts` | PASS（9/9） |
| `tests/self-upgrade/fs-write-replace.test.ts` | PASS（8/8） |
| `tests/behavior-fs.test.ts` | PASS（1/1） |
| server `tsc --noEmit` | PASS（0 error） |
| client `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；fs-write 336、security-gateway 290、sandbox-grant 240） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe3.ts
cd server && node --import tsx ../tmp/rsi-probe4.ts
cd server && node --import tsx ../tmp/rsi-probe5.ts
cd server && node node_modules/vitest/vitest.mjs run <上述用例> --reporter=dot
cd server && node ../scripts/check-file-size.mjs
```

UNEXEC：

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配），属环境问题。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 临时凭据过期）。

遗留项（沿用，状态不变）：

- `scripts/file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。

---

## 变更文件

- 修改：`server/src/tools/builtin/fs-write.tool.ts`（rename 目标范围锁）
- 修改：`server/src/services/tools/security-gateway.ts`（rename 目标敏感路径）
- 修改：`server/src/services/tools/sandbox-grant.service.ts`（复用者 abort）
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND3-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe3.ts`、`tmp/rsi-probe4.ts`、`tmp/rsi-probe5.ts`（可删除）

采纳边界：`server/src/tools/` 属 D1 自动采纳面；`server/src/services/tools/` 不在 D1，合并时需人工 promote。