# T-13 审计报告一键导出 · M2 对抗互审闭环报告

> 日期：2026-12-30 · 归因：attribution=human（用户指令「嗯，自动推进」）
> 产物：`server/src/services/export/audit-report.service.ts`（243 行）、`GET /api/v1/runs/:runId/audit/export?format=md|json`、`client/src/components/product/AuditExportButton.tsx`（78 行）、`server/tests/audit-report-export.test.ts`（10 例）、`server/tests/audit-export.route.test.ts`（4 例）
> 状态：14/14 Vitest 判据、双端 typecheck、client 82 文件 460 用例、五项生产读数全 PASS；进化树节点 `m2-t13`

## 功能口径

- 5 段固定中文标题：`## 1. 工具调用`、`## 2. 审批记录`、`## 3. 文件变更`、`## 4. 运行证据`、`## 5. 质量评分`；围栏感知守卫保证内容无法伪造同级标题、围栏内原文不被破坏。
- 自动脱敏：`sk-`/`Bearer` 短凭证（4+）、`api_key/secret/token/password/authorization` 键值（含 JSON 转义引号）、Unix 绝对路径（含 `/etc` `/opt` `/root` 等）、Windows 盘符路径、UNC `\\server\share`；返回准确替换次数。
- 安全边界：动态安全围栏（防反引号注入）、单块 8000 / 全文 100000 字符上限、截断后补闭合围栏、损坏 JSON 降级占位、文件名净化 + ASCII 回退 + RFC 5987 Content-Disposition、非法 format → 400 既有 `VALIDATION_ERROR` 码、会话归属沿用 `assertSessionOwned`（403）。
- 客户端：审计台 `<AuditExportButton runId={runId} />` 一键导出 MD/JSON，透传 `X-Device-Token`，`URL.revokeObjectURL` 延迟回收；挂载对 `AuditView.tsx` 净增 0 行（守住 ceiling 617）。

## M2 交叉审查与裁决

| 级别 | 发现 | 归属与裁决 |
|---|---|---|
| P0 | `exportRunAudit` 未带 `X-Device-Token`，已绑定会话点击导出必 403 | **改客户端**：`exportRunAudit(runId, format, deviceToken?)` 透传令牌，按钮从 `useServerSessionStore.getState().deviceToken` 取值 |
| P1 | `UNIX_PATH_RE` 白名单漏 `/etc/shadow`、`/opt/...`、`/root/.ssh/id_rsa` 与 UNC 路径 | **改服务**：扩展 Unix 根白名单并补 UNC 正则，保持 JSON 转义安全 |
| P1 | `guardHeadings` 不感知围栏，破坏围栏内 `## ` 原文且可被内容伪造标题 | **改服务**：改为围栏感知，仅转义围栏外同级标题 |
| P1 | 文件名 `codelens-audit-<run>-md` 缺扩展名；Controller 二次 `sanitizeFilenamePart` 把长 runId 的后缀截掉 | **改服务+控制器**：输出 `codelens-audit-<runPart>.md|json`（runPart ≤40、内部 `..`→`_`），控制器去掉重复净化 |
| P1 | 截断测试把密钥放在 8000 字符单块截断之后 → 假绿；10 例全纯函数测试无路由覆盖 | **改测试**：密钥前置到前 8000 字符；新增 `server/tests/audit-export.route.test.ts`（400/403/404/200 MD+JSON Content-Type/Disposition 与脱敏） |
| P1 | 客户端 `anchor.download` 与服务端 `Content-Disposition` 文件名口径冲突 | 两侧统一为 `codelens-audit-<sanitized runId>.<format>`；blob 下载以客户端净化名为准 |
| P2 | 文档级截断留下未闭合围栏；短凭证 `sk-abc123`/`Bearer short12` 漏脱敏；`URL.revokeObjectURL` 同步回收 | 全部修复：截断补闭合围栏、阈值 4+、延迟 0ms 回收 |

## 验证读数

- `npx vitest run tests/audit-report-export.test.ts tests/audit-export.route.test.ts` → **14/14 PASS**
- `npm run typecheck --prefix server` / `--prefix client` → Exit 0
- `npm test --prefix client` → **82 文件 / 460 用例 PASS**
- `node scripts/production-check.mjs` → **5/5 PASS**（含 Edge 浏览器零控制台错）
- `check:file-size` 1729/1729 · `check:api-contract` 4/4 · `check:value` 6/6 · `check-doc-refs` 9/9 · `check:ledger` 8/8 · `evolution-tree check` 6 nodes / `frontier=m2-t13`

## 契约补充（留痕）

- 契约除 ①–④ 类脱敏外另含「无键名凭证字面量」规则（`s3cr3t` / `p@ssw0rd` / `tok_` / `AKIA`），由 `CREDENTIAL_LITERAL_RE` 实现并受测试覆盖。
- 审计台既有 `getRunAudit(runId)` 未透传设备令牌（历史问题，非本轮引入）；本轮导出按钮已正确透传，避免新功能继承该缺口。
