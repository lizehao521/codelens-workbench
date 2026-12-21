# 贡献指南

CodeLens 是**单用户自托管**项目，欢迎提 issue、fork 与 PR；PR 会人工审阅后合并。

## 开工前

1. 读 [AGENTS.md](AGENTS.md)（仓库级操作规则）与 [docs/agent/CODELENS-MANUAL.md](docs/agent/CODELENS-MANUAL.md)（运行态自述）
2. 契约以 [docs/agent/spec.md](docs/agent/spec.md) 为唯一真相源；对外措辞守 [产品宪法补丁](docs/design/产品宪法补丁.md) §5

## 验证门禁（与仓库纪律一致，不开后门）

- `cd server && npm run test:acceptance`（typecheck + vitest + 验收套件 + krsi + 工具契约）
- `cd client && npm test`；端到端 `bash scripts/e2e.sh`
- 改动 `src/` 后必须重跑对应验证；**未跑 = UNEXEC，不算通过**
- 行数棘轮（`scripts/file-size-baseline.json`）只压不抬；确需抬必须人工归因并写明理由

## 提交规范

- Conventional Commits：`feat` / `fix` / `docs` / `chore` / `test` / `deploy`（+ 作用域），见 [CHANGELOG.md](CHANGELOG.md)
- 合并时带上 RSI 后台循环自然落盘的变动（`.self-upgrade/` 账本等），见 AGENTS.md §4
- 改前留档 `.bak` **不入库**

## 诚实纪律

- 不伪造证据：未执行写 UNEXEC；账本只追加可验证记录
- 发现「合并入口隐性契约」类问题（守护脚本端口假设、CSP、外链依赖、路径硬编码、门禁变红）请在 issue 里按 5 类逐条核对
