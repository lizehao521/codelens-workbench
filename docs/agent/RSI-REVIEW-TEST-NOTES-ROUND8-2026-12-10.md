# RSI 审查测试运行备注（第八轮，2026-12-10）

> 对应审查轮次：artifacts 服务（`server/src/services/artifacts/artifact.service.ts`）与 tool-result 仓储类型。
> 本轮 `code.review` 对抗服务已恢复（HTTP 200），报告 `ec6c5d7d-6f82-4673-8e61-35b35384e57d`，共 8 条问题；其中 2 条安全 P1 已修，类型/死代码两项随类型收敛一并处理。

## 1. artifact 读取安全（probe13）

- 目的：
  1. 正常 artifact 能读出正文与字节数；
  2. 词法越界（`../outside.txt`）→ `ArtifactPathEscapeError`；
  3. 文件不存在 → `ArtifactNotFoundError`；
  4. 超过 `MAX_ARTIFACT_READ_BYTES` → `ArtifactTooLargeError`，且判定发生在分配缓冲区之前；
  5. 沙箱内符号链接指向沙箱外 → `ArtifactPathEscapeError`。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe13.ts
  ```
- 预期：`probe13: 5/5 passed`，退出码 0。
- 实跑：PASS（5/5；本机允许创建符号链接，符号链接用例实际执行，未打印 SKIP）。
- 覆盖说明：
  - 超限文件用 `truncate` 造 `MAX+1` 大小，读取前即抛错；
  - 符号链接用例若宿主不允许创建会打印 SKIP 并跳过，本轮未跳过。

## 2. tool-result 仓储类型（类型检查）

- 目的：`listBySession` / `getByIdInSession` 的返回类型显式包含 SQL join 出的 `tool_name` / `call_id`，不再依赖交叉类型断言；`ArtifactService` 用 `hasArtifact` 类型守卫收窄 `artifact_path`，移除 `?? ''` 死代码。
- 运行方式：
  ```bash
  cd server && npx tsc --noEmit
  ```
- 预期：0 error。
- 实跑：PASS（0 error）。

## 3. 回归/闸门

| 检查 | 结果 |
| --- | --- |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；artifact.service 168 行、tool-result.repository 95 行） |
| `tmp/rsi-probe13.ts` | PASS（5/5） |

说明：`server/tests` 下没有 `*artifact*` 专用用例（glob 命中 0），本轮由 probe13 补位；建议后续把「超限先判大小」「symlink 逃逸」固化为正式用例（测试属人所有，未改）。

## 4. UNEXEC

- `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例（React 19 `act` 运行态不匹配）。
- artifact HTTP controller 的 400/404/413 映射未做端到端验证（本轮只测 service 层）。

## 5. 遗留（沿用）

- `file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` 漂移。
- `http-request` 兜底 errno 表。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。
- `ArtifactNotFoundError` 未保留原始 `cause`（Node Error options），排障时只能看到统一文案；属可观测性改进，未改。