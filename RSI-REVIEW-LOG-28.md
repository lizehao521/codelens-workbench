# RSI 第二十八轮审查交付日志

> 日期：2026-12-10
> 范围：共享 glob 编译器（`server/src/tools/builtin/glob.ts`，被 fs.read / code.search / fs.glob 共用）。
> 对抗模式：`code.review` 上游本轮返回 HTTP 503（CodeArts 凭据过期），改用「静态闸门 + 分层深读 + 可执行探针」；probe29 12/12 通过。
> 纪律：未改动 `tests/`、`scripts/`；跑过写 PASS，条件不具备写 UNEXEC。

---

## P2（glob 占位符字面量碰撞，已修）

- 位置：`glob.ts` 的 replace 链
- 发现：
  - 旧实现用字符串占位符实现 `**` 的零层语义：
    ```ts
    .replace(/\*\*\//g, '::DOUBLE_STAR_SLASH::')
    .replace(/\*\*/g, '::DOUBLE_STAR::')
    ...
    .replace(new RegExp(WILDCARD_DOUBLE_STAR, 'g'), '.*')
    .replace(/::DOUBLE_STAR_SLASH::/g, '(?:.*/)?')
    ```
  - 占位符是普通字符串，用户 pattern 里出现同名字面量时会被当成占位符：
    - `::DOUBLE_STAR::` → `.*`，字面量变成通配符，匹配任意路径；
    - `::DOUBLE_STAR_SLASH::` → `(?:.*/)?`，匹配任意目录层；
  - 三处调用方（`fs.read` 的 glob、`code.search`、`fs.glob`）都受影响；
  - 例如 `fs.glob { pattern: "::DOUBLE_STAR::" }` 会列出全部文件，而不是匹配同名文件。
- 处置：改为逐字符扫描，无占位符：
  ```ts
  export function globToRegExp(glob: string): RegExp {
    let out = '^';
    for (let i = 0; i < glob.length; i += 1) {
      const ch = glob.charAt(i);
      if (ch === '*') {
        if (glob[i + 1] === '*') {
          i += 1;
          if (glob[i + 1] === '/') {
            i += 1;
            out += '(?:.*/)?';
          } else {
            out += '.*';
          }
        } else {
          out += '[^/\\\\]*';
        }
      } else if (ch === '?') {
        out += '[^/\\\\]';
      } else if (/[.+^${}()|[\]\\]/.test(ch)) {
        out += `\\${ch}`;
      } else {
        out += ch;
      }
    }
    return new RegExp(`${out}$`);
  }
  ```
  - `**/` 直接生成 `(?:.*/)?`，零层或多层目录；
  - `**` 生成 `.*`；
  - `*` 生成 `[^/\\]*`；
  - `?` 生成 `[^/\\]`；
  - 其余正则元字符逐个转义；
  - 字面量 `::DOUBLE_STAR::` 不含 `*`，原样进入正则，按字面量匹配。
- 验证：probe29 的 `literal placeholder matches itself`、`literal placeholder does not match arbitrary text`、`literal slash placeholder matches itself`、`literal slash placeholder does not match a path pair` 通过。

---

## P3（记录，未改）

1. **没有专门的 glob 单元用例**
   - `server/tests` 下无 `*glob*` 用例；
   - `fs.read`/`code.search`/`fs.glob` 也没有直接断言 `globToRegExp`；
   - probe29 为一次性补位；
   - 建议固化“占位符字面量 + 零层 `**/` + 不跨分隔符”三条断言（测试属人所有，未改）。

2. **生成的 RegExp 可能含多个 `.*`**
   - `**/**/**` 会生成连续 `.*.*.*`，最坏回溯为多项式；
   - pattern 长度上限 200，且只作用于沙箱内路径，风险有限；
   - 若需强约束，可合并连续 `.*` 或限制 `**` 段数。

3. **反斜杠语义按字面量处理**
   - 当前 `\` 被转义为字面反斜杠，与 Windows 路径分隔符的直觉不同；
   - 三处调用方统一用 `/` 归一化路径，行为一致。

4. **`**` 可匹配空字符串**
   - `a/**/b` 与 `a/**b` 的零层语义依赖 `(?:.*/)?`；
   - 符合 RFC 9535，但与部分 shell glob 的 `**` 行为不同，文档需注明。

---

## 验证证据

| 项 | 结果 |
| --- | --- |
| `tmp/rsi-probe29.ts`（12 条断言） | PASS（12/12） |
| `server/tests/behavior-fs.test.ts` | PASS（1/1） |
| `server/tests/self-upgrade/fs-read-observation.test.ts` | PASS（7/7） |
| server `tsc --noEmit` | PASS（0 error；首版因 `noUncheckedIndexedAccess` 报 TS2345，已修正） |
| `check:file-size` | PASS（943/943，0 越线；glob 约 33 行） |

运行方式：

```bash
cd server && node --import tsx ../tmp/rsi-probe29.ts
cd server && node node_modules/vitest/vitest.mjs run tests/behavior-fs.test.ts tests/self-upgrade/fs-read-observation.test.ts --reporter=dot
cd server && node node_modules/typescript/bin/tsc --noEmit
cd server && node ../scripts/check-file-size.mjs
```

probe29 覆盖：

1. `::DOUBLE_STAR::` 匹配自身字面量；
2. `::DOUBLE_STAR::` 不匹配任意文本（旧实现会匹配 `abc`）；
3. `::DOUBLE_STAR_SLASH::` 匹配自身字面量；
4. `::DOUBLE_STAR_SLASH::` 不匹配 `a/b`（旧实现会匹配）；
5. `**/*.ts` 匹配零层（`a.ts`）、一层（`a/b.ts`）、多层（`a/b/c.ts`）；
6. `a/**/b` 匹配零层（`a/b`）与一层（`a/x/b`）；
7. `*.ts` 不跨分隔符（不匹配 `a/b.ts`）；
8. `?` 恰好一个字符；
9. `a+b.ts` 的 `+` 被转义，不匹配 `aab.ts`。

旧实现下第 1–4 组失败；本轮未回退源码复跑旧分数，probe29 为行为断言。

---

## UNEXEC

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- `.tsx` 组件用例：本运行态 `act is not a function`（React 19 运行态与测试导入不匹配）。
- LLM 对抗服务 `code.review`：HTTP 503（CodeArts 凭据过期）。
- 真实 `fs.glob`/`code.search` 在含 `::DOUBLE_STAR::` 文件名上的端到端匹配未跑；probe29 直接覆盖 `globToRegExp`。
- ReDoS 压测未跑；只做静态走查。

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

- 修改：`server/src/tools/builtin/glob.ts`
  - 删除 `WILDCARD_DOUBLE_STAR` 占位符与 replace 链
  - 改为逐字符扫描生成正则
  - `**/` → `(?:.*/)?`、`**` → `.*`、`*` → `[^/\\]*`、`?` → `[^/\\]`
- 新增：`docs/agent/RSI-REVIEW-TEST-NOTES-ROUND22-2026-12-10.md`
- 一次性探针：`tmp/rsi-probe29.ts`（可删除）

采纳边界：`src/tools/` 属 D1 自动采纳面（`src/tools/`、`src/utils/`），可按 D1 流程；合并时仍需常规验证。