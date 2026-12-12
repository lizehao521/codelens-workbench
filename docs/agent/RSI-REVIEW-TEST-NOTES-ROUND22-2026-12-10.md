# RSI 审查测试运行备注（第二十二轮，2026-12-10）

> 对应审查轮次：`globToRegExp` 的占位符碰撞与通配语义
> （`server/src/tools/builtin/glob.ts`，被 fs.read / code.search / fs.glob 共用）。
> 本轮 `code.review` 上游返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

## 1. 用户 pattern 与内部占位符碰撞（probe29）

- 目的：
  1. 旧实现用 replace 链：
     ```ts
     .replace(/\*\*\//g, '::DOUBLE_STAR_SLASH::')
     .replace(/\*\*/g, '::DOUBLE_STAR::')
     ...
     .replace(new RegExp(WILDCARD_DOUBLE_STAR, 'g'), '.*')
     .replace(/::DOUBLE_STAR_SLASH::/g, '(?:.*/)?')
     ```
  2. 占位符是普通字符串，用户 pattern 里出现同名字面量时会被当成占位符：
     - `::DOUBLE_STAR::` 变成 `.*`，字面量变成通配符，匹配任意路径；
     - `::DOUBLE_STAR_SLASH::` 变成 `(?:.*/)?`，匹配任意目录层。
  3. 修复后改为逐字符扫描，不再有占位符：
     - `*` → `[^/\\]*`；
     - `**` → `.*`；
     - `**/` → `(?:.*/)?`（零层或多层目录）；
     - `?` → `[^/\\]`；
     - 其余正则元字符逐个转义。
- 运行方式：
  ```bash
  cd server && node --import tsx ../tmp/rsi-probe29.ts
  ```
- 预期：`probe29: 12/12 passed`，退出码 0。
- 实跑：PASS（12/12）。
- 覆盖：
  1. `::DOUBLE_STAR::` 匹配自身字面量；
  2. `::DOUBLE_STAR::` 不匹配任意文本（旧实现会匹配 `abc`）；
  3. `::DOUBLE_STAR_SLASH::` 匹配自身字面量；
  4. `::DOUBLE_STAR_SLASH::` 不匹配 `a/b`（旧实现会匹配）；
  5. `**/*.ts` 匹配零层（`a.ts`）、一层（`a/b.ts`）、多层（`a/b/c.ts`）；
  6. `a/**/b` 匹配零层（`a/b`）与一层（`a/x/b`）；
  7. `*.ts` 不跨分隔符（不匹配 `a/b.ts`）；
  8. `?` 恰好一个字符；
  9. `a+b.ts` 的 `+` 被转义，不匹配 `aab.ts`。

> 旧实现下第 1、2、3、4 组失败；本轮未回退源码复跑旧分数，probe29 为行为断言。

## 2. 回归与闸门

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe29.ts` | PASS（12/12） |
| `server/tests/behavior-fs.test.ts` | PASS（1/1） |
| `server/tests/self-upgrade/fs-read-observation.test.ts` | PASS（7/7） |
| server `tsc --noEmit` | PASS（0 error） |
| `check:file-size` | PASS（943/943，0 越线；glob 约 33 行） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe29.ts
cd server && node node_modules/vitest/vitest.mjs run tests/behavior-fs.test.ts tests/self-upgrade/fs-read-observation.test.ts --reporter=dot
cd server && node node_modules/typescript/bin/tsc --noEmit
cd server && node ../scripts/check-file-size.mjs
```

## 3. P3（记录，未改）

1. **没有专门的 glob 单元用例**
   - `server/tests` 下无 `*glob*` 用例；
   - probe29 为一次性补位；
   - 建议固化“占位符字面量 + 零层 `**/` + 不跨分隔符”三条断言（测试属人所有，未改）。

2. **生成的 RegExp 可能含多个 `.*`**
   - `**/**/**` 这类 pattern 会生成连续 `.*.*.*`，最坏回溯为多项式；
   - pattern 长度上限 200，且只作用于沙箱内路径，风险有限；
   - 若需强约束，可合并连续 `.*` 或限制 `**` 段数。

3. **反斜杠语义按字面量处理**
   - 当前 `\` 被转义为字面反斜杠，与 Windows 路径分隔符的直觉不同；
   - 三处调用方统一用 `/` 归一化路径，行为一致。

4. **`**` 可匹配空字符串**
   - `a/**/b` 与 `a/**b` 的零层语义依赖 `(?:.*/)?`；
   - 现有语义符合 RFC 9535，但与部分 shell glob 的 `**` 行为不同，文档需注明。

## 4. UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- 真实 `fs.glob`/`code.search` 在含 `::DOUBLE_STAR::` 文件名上的端到端匹配未跑；probe29 直接覆盖 `globToRegExp`。
- ReDoS 压测未跑；只做静态走查。

## 5. 遗留（沿用）

- `file-size-baseline.json` 的 `ssrf-guard` 条目红灯（需 `attribution=human` + 重锚）。
- `server/.env` 的 `DEEP_ASSESSOR_BASE_URL` / `RSI_AUTHOR_MODEL` 漂移。
- `http-request` 兜底 errno 表（`ERR_UNESCAPED_CHARACTERS` 仍会落到 network+retryable）。
- `approval-secret` Windows ACL。
- `file-batch` 目录删除快照缺失。
- MCP ASCII 工具名仍可能撞名（`get-issue` 与 `get issue`）。
- `mcp-config.store.patch` 未校验 `env`/`args`/`cwd` 形状。
- `ChannelRouter.getModelProbeStatus` 未接线（P3）。
- `redactSecrets` 文本过度打码、数组裸字符串（P3）。