# GitHub push report (2026-12-24)

- repo: https://github.com/lizehao521/codelens-local-agent-workbench → 实际为 `lizehao521/codelens-workbench`（旧名仓库已 404，token 归属账号仓库列表确认为现名）
- main previous SHA: 85bd8116aa26220081094dca355260ab4e200dea
- new commit: 026105b687cb830318a452d7a0c6cf507ae7ca8e
- commit message: `sync: local workbench state 2026-12-24 (272 new, 181 updated)`
- 变更总量：453 files changed, 70789 insertions(+), 4163 deletions(-)
- 验证：`git ls-remote` 远程 refs/heads/main == 026105b，与本地提交一致

## 过程要点（排障记录）

1. 本地目录 `codelens-workbench` **不是 git 仓库**（无 `.git`，仅保留 .gitignore 等文件），无法直接 push。
2. 直连 github.com 失败：本机 DNS（`::1` 本地服务）解析不了 github.com，直连默认 IP 20.205.243.166 超时/重置。
3. 处置：向 `C:\Windows\System32\drivers\etc\hosts` 追加 `140.82.112.3 github.com`（连通验证 HTTP 200）；api.github.com 用 140.82.112.6（curl --resolve）验证 token 有效性（HTTP 200）。
4. 流程：浅克隆（`--depth 1`，完整 clone 过慢 ~10KB/s）→ robocopy /E 只增改同步（保护远程独有文件 LICENSE/CONTRIBUTING.md/README.en.md/SECURITY.md，未镜像删除）→ git add -A → commit → push。

## 排除未入库项（依据）

- `.self-upgrade/baseline.json.bak*`（24 份）：AGENTS.md 规定改前留档 `.bak` 不入库
- `.qwen/`、`.trae-html-share-packages/`、`server/.temp/`：外来工具目录 / 临时目录
- `node_modules/`、`.artifacts/`、`codelens-run/`（84M 运行态）、`junit-report/`、`.uploads/`、`.codelens/`、`.box-agent*`、`.codeartsdoer/`：ignore 或运行态
- `docs/review/` 下 70 个 >1M 的 vitest 输出快照 JSON（round49-54 等，共 ~112M）：可重跑产物，未入库
- 行尾：autocrlf=true 下 add 已规范化，假 M（~2000 条）自动消除

## 安全备注

- 推送所用 PAT 已在会话明文出现，建议尽快在 GitHub → Settings → Developer settings → Tokens 撤销并换新。
- hosts 条目 `140.82.112.3 github.com` 为排障写入；网络恢复或 GitHub 换 IP 后建议删除该行。