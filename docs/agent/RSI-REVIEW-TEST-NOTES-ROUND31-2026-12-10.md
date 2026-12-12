# RSI 审查 · 第三十七轮测试运行备注（2026-12-10）

范围：`server/src/validators/agent.schema.ts` 的云元数据黑名单
修复项：IPv4-compatible IPv6（`::169.254.169.254` / URL 序列化后的 `[::a9fe:a9fe]`）未折叠回 IPv4，绕过 `customBaseUrl` 的元数据拦截（第三十轮只补了 IPv4-mapped）。

## 1. 一次性对抗探针 probe39

- 文件：`tmp/rsi-probe39.ts`（一次性，可删）
- 运行：`cd server && node --import tsx ../tmp/rsi-probe39.ts`
- 目的：`new URL()` 对两种 IPv6 写法的序列化形态都必须被拦截，公网地址不得误杀，本机模型仍允许。
- 覆盖：
  1. `http://[::169.254.169.254]` → 拒；
  2. `http://[::a9fe:a9fe]` → 拒；
  3. `http://[::ffff:a9fe:a9fe]` → 拒（上一轮已覆盖的回归）；
  4. `http://169.254.169.254`、带尾点 FQDN、`[fd00:ec2::254]` → 拒；
  5. `[::ffff:8.8.8.8]`、`[::8.8.8.8]`、`[2001:4860:4860::8888]`、`127.0.0.1:8080` → 放行。
- 预期：10/10，exit 0。
- 实跑：
  ```
    ok http://[::169.254.169.254] -> false
    ok http://[::a9fe:a9fe] -> false
    ok http://[::ffff:a9fe:a9fe] -> false
    ok http://169.254.169.254 -> false
    ok http://metadata.google.internal. -> false
    ok http://[fd00:ec2::254] -> false
    ok http://[::ffff:8.8.8.8] -> true
    ok http://[::8.8.8.8] -> true
    ok http://[2001:4860:4860::8888] -> true
    ok http://127.0.0.1:8080 -> true
  probe39: 10/10 passed
  ```
- 证据边界：修复前 `canonicalMetadataHost` 只匹配 `^::ffff:`，`[::a9fe:a9fe]` 原样返回，`BLOCKED_METADATA_HOST` 不命中；本轮未回退源码复跑旧分数，probe39 为行为断言。

## 2. 回归用例

- `server/tests/agent-custom-baseurl.test.ts`：12/12 PASS。
- 运行方式：`test.run`，`root=server`，超时 120s。

## 3. 静态闸门

- `cd server && node node_modules/typescript/bin/tsc --noEmit`：exit 0，0 error。
- `cd server && node ../scripts/check-file-size.mjs`：943/943 达标、0 越线；`agent.schema.ts` 84 行。
- `code.review`（文件级，`server/src/validators/agent.schema.ts`）：1 条代码风格（第 48 行超 120 列），已折行修复；报告 `253b95ce-b75e-473f-9abb-f9d3c7772f3b`，其余维度（语法/类型/安全/死代码/圈复杂度）通过。

## 4. 未执行（UNEXEC）

- 全量 `npm run test:acceptance`、client 全量 57 文件、`scripts/e2e.sh`。
- 真实云环境（AWS/GCP/Azure）经 `customBaseUrl` 访问元数据端点的端到端复现未构造；probe39 覆盖规范化 + schema 判定。
- 其他云厂商元数据地址（`100.100.100.200`、`169.254.170.2`、`168.63.129.16`）未纳入黑名单，属已知覆盖缺口，未在本轮扩大改动。
- `.tsx` 组件用例仍受本运行态 React 19 `act is not a function` 影响。