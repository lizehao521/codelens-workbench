# RSI 审查测试运行备注（第三轮，2026-12-10）

> 对应审查轮次：写范围锁（write-guard/fs-write rename）与沙箱授权并发边界。
> 纪律：未改动 `tests/`；跑过写 PASS，条件不具备写 UNEXEC。

## 1. 本轮改动对应的可执行探针

### 1.1 `rename` 目标不得移出写范围（probe3）

- 目的：`writeScope.allow=['src/a']` 时，`rename src/a/x.txt → outside/x.txt` 必须被 `WRITE_GATE_CLOSED` 拒绝，源文件保持原位、目标不产生；范围内的 `src/a/x.txt → src/a/y.txt` 必须成功。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe3.ts
  ```
- 预期：`probe3: 5/5 passed`，退出码 0。
- 实跑：PASS（5/5）。

### 1.2 `rename` 目标不得绕过敏感路径拒绝（probe4）

- 目的：源路径在授权目录内、目标为同目录 `.env` 时必须 `SECURITY_DENIED`；工作区内（非授权目录）的 `.env` 目标必须放行，确认只收紧“工作区之外”。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe4.ts
  ```
- 预期：`probe4: 3/3 passed`，退出码 0。
- 实跑：PASS（3/3）。

### 1.3 复用待决授权时的 abort 语义（probe5）

- 目的：同一会话对同一目录第二次 `requireGrant` 复用待决请求时，第二个调用方的 `AbortSignal` 必须立即得到 `deny`；第一个调用方仍保持 pending，直到 `decide(false)` 才结算。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe5.ts
  ```
- 预期：`probe5: 3/3 passed`，退出码 0。
- 实跑：PASS（3/3）。

## 2. 定向用例

统一运行方式：

```bash
cd server && node node_modules/vitest/vitest.mjs run <文件> --reporter=dot
```

| 用例 | 目的 | 预期 | 实跑 |
| --- | --- | --- | --- |
| `tests/security-gateway.test.ts` | 风险升级 / 路径准入 / 敏感路径 | 全绿 | 10/10 PASS |
| `tests/plan-write-integration.test.ts` | 写范围锁与计划准入联动 | 全绿 | 10/10 PASS |
| `tests/sandbox-attack.test.ts` | symlink/越界攻击面 | 全绿 | 5/5 PASS |
| `tests/sandbox-grants.test.ts` | 一次性授权并入 allowDirs | 全绿 | 6/6 PASS |
| `tests/fs-write-git-guard.test.ts` | `.git/hooks`/`.git/config` 写入必拒 | 全绿 | 9/9 PASS |
| `tests/self-upgrade/fs-write-replace.test.ts` | replace 命中/替换/回读 | 全绿 | 8/8 PASS |
| `tests/behavior-fs.test.ts` | create/read/list/overwrite 链路 | 全绿 | 1/1 PASS |

## 3. 闸门

| 检查 | 结果 |
| --- | --- |
| server `tsc --noEmit` | PASS（0 error） |
| client `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线） |

## 4. UNEXEC

- `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配），属环境问题。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期），本轮由三个探针 + 定向用例替代。

## 5. 遗留（沿用）

- `file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 不覆盖递归删除的目录快照（已知边界，未改）。