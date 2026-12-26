# GitHub 推送诊断 · 2026-12-26

> 目标仓库：`https://github.com/lizehao521/codelens-workbench`（public · 默认分支 `main` · 远端 HEAD `68f01c86`，2026-12-25 16:06）
> 结论先行：**本地与远端已双向分叉，不能整目录推送**。全量推会覆盖远端 2.86.6 的代码与文档体系。

---

## 一、网络：git 协议不可达，HTTP/API 可达

| 通道 | 实测 | 判定 |
|---|---|---|
| `github.com:443`（git clone/push 走这条） | `Connection was reset` / `Failed to connect after 21083 ms` | **不可用** |
| `codeload.github.com`（tarball） | **200 · 10,708,662 B · 3.2 s** | 可用 |
| `api.github.com`（REST / Git Data API） | **200**（commits / trees / contents 均正常） | 可用 |

→ `git push` 物理上做不了；可行的推送路径是 **Git Data API**（`POST /git/blobs` → `POST /git/trees{base_tree}` → `POST /git/commits` → `PATCH /git/refs/heads/main`），它只做增量 patch、不会删除远端文件。

---

## 二、本地 vs 远端：双向分叉（关键）

基线：远端 `main` tarball 解压 2,385 文件；本地（排除 node_modules / 构建产物 / 本地产物目录）2,961 文件。

| 分类 | 数量 | 说明 |
|---|---|---|
| 相同 | 1,938 | — |
| 本地新增 | 633 | 含 551 个 `docs/review` 探针/证据、21 个 ppt_decks、23 个 round*.md 等 |
| 本地修改 | 390 | **其中 276 只是 CRLF 行尾差异**（本地 Windows，仓库 LF），真实差异 **114** |
| 远端有、本地无 | **57** | 见下 |

### 2.1 远端领先的证据（本地是旧线）

| 证据 | 远端 | 本地 |
|---|---|---|
| `version.json`（版本 SSOT） | **2.86.6** | **文件不存在** |
| `CHANGELOG.md` | **52,584 B** | 11,188 B |
| `docs/prompt-book/` | **01-方法论 / 02-agent-prompt-pack / 03-decision-skills / 04-competition-template / README（2,331 B 导览）** | 只有轮 68 新建的 `README.md`（1,490 B）+ v4.1 手册 |
| `docs/agent/CODELENS-MANUAL.md` | 28,718 B | 28,517 B |
| `server/src/services/agent/checkpoint-notice.ts`、`server/src/services/tools/write-intent.ts` | **存在** | **缺失，且本地全仓 0 引用** |
| `scripts/check-*.mjs`（change-forms / defects / doc-figures / ledger / review-independence / service-writes / version-ssot）+ `scripts/lib/gate-root.mjs` + `sync-version.mjs` | **存在** | **全缺** |
| `LICENSE` / `SECURITY.md` / `CONTRIBUTING.md` / `README.en.md` / `.github/ISSUE_TEMPLATE/*` | **存在** | **全缺** |
| `docs/review/ledger-rounds.md` / `defects-clauses.json` / `d2/` / `d3/R9/`（元裁决·红队·蓝军） | **存在** | **全缺** |
| 本地 `package.json` 版本 | — | 2.78.0 |

**本地缺失的 57 个文件里包含 LICENSE、SECURITY、7 个机检脚本、2 个 src 模块、12 个测试、版本 SSOT** —— 若做 force push，这些会被删除。

### 2.2 本地领先的部分（真实产物）

| 类别 | 内容 |
|---|---|
| 轮次文档 | `docs/review/round55`–`round68` 共 23 个 `.md`（远端账本停在轮 54） |
| v4.1 协议手册 | `docs/prompt-book/CODELENS-EVOLUTION-PLAYBOOK-v4.1.md`（34,071 B，远端只有 `docs/agent/…-v4.md`） |
| 止损/缺陷台账 | `docs/review/defects.jsonl`（4 条 deferred + recheck_date） |
| 轮 59–68 拆出的 10 个 src 模块 | `upstream-sse-parser` · `call-resolver-gateway` · `call-resolver-stages` · `model-sync-parse` · `checkpoint-capture` · `checkpoint-util` · `agent-verify-outcome` · `http-request.outcome` · `tool-forge-ops` · `tool-forge-spec` |
| 13 个判据测试 | `server/tests/scripts/*`（gate-debt / repro / cross-review 系列）+ `upstream-sse-parser.test.ts` |
| 4 个 scripts | `scripts/review/gate-debt.mjs` · `lib/gate-debt.mjs` · `lib/repro-spec.mjs` · `repro-test.mjs` |

### 2.3 本地不能推的东西（隐私/垃圾）

`.uploads/`（docx·pdf·中文私密文本）· `.codeartsdoer/.codebase/` · `.qwen/settings.local.json` · `.scratch/` · `.trae-html-share-packages/` · `ppt_decks/`（21 个含截图）· `shot-0*.png` · `*.bak`（`CAPABILITY-LEDGER.md.bak` / `RSI-REVIEW-LOG-NEW.md.bak`）· `server/.temp/` · `acct-data/` · `candidates/` · `junit-report/`

---

## 三、为什么不能"直接推送"

1. **114 个真实修改中，绝大部分是 2.78.0 覆盖 2.86.6**（例：`CAPABILITY-LEDGER.md` 本地 177 KB/轮 67 vs 远端 85 KB/轮 54 —— 账本这条本地领先，但 `CHANGELOG`、`MANUAL`、`prompt-book/README` 是远端领先）。逐文件方向不一致，整批推送必然破坏其中一边。
2. **force push 会删掉 57 个远端文件**（含 LICENSE）。
3. **推 10 个新模块 + 13 个测试会让远端 CI 变红**：新模块 import 的是本地 2.78.0 的类型签名，远端 2.86.6 已改过；远端全量 `tsc` 会编译到这些新文件。

---

## 四、三条可选路径

| 路径 | 内容 | 风险 | 远端影响 |
|---|---|---|---|
| **A · 只推文档**（推荐先做） | 23 个 round*.md + v4.1 手册 + defects.jsonl + 守护回执，纯新增、不覆盖任何远端文件 | 低 | 远端 CI 不受影响（文档不参与构建） |
| **B · 文档 + 代码新模块** | A + 10 个 src 模块 + 13 个测试 + 4 个 scripts | 中 | 远端全量 tsc 可能红（类型签名与 2.86.6 不一致） |
| **C · 先同步再合并** | 把远端 2.86.6 拉到独立目录，在其上重放本地轮 55–68 的改动，人工合并后整推 | 工作量最大，但唯一能收敛两条线 | 正确 |

## 五、执行前提（两条）

1. **凭据**：API 路径需要 token，且只能从环境变量读（不落盘、不进命令）。PowerShell：`$env:GITHUB_TOKEN="<token>"`。
2. **脚本已就绪**：`codelens-run/tmp-push/push-api.mjs`（默认 dry-run，`--apply` 才写；`base_tree` 增量 patch，绝不删远端文件）。

---

## 六、A 方案已就绪（用户已选定：只推文档）

白名单已收敛为**纯文档 + 只推远端没有的新增文件**（`modify` 一律跳过，避免 2.78.0 覆盖 2.86.6）。

**dry-run 实测：`add=24 / modify=0`**

| 类别 | 文件 |
|---|---|
| v4.1 协议手册 | `docs/prompt-book/CODELENS-EVOLUTION-PLAYBOOK-v4.1.md`（34,071 B） |
| 轮次文档 21 个 | `round55` / `round56` / `round57` / `round58`×2 / `round59`×2 / `round60`×2 / `round61`×2 / `round62` / `round65`×2 / `round66`×2 / `round67` / `round68`×3 / `round69`×3 |
| 守护回执 2 个 | `round68-guardian-receipt.md` / `round69-guardian-receipt.md` |

**被正确跳过**：`defects.jsonl`（远端已有 20,331 B 版本，本地 3,672 B 较旧）· `docs/prompt-book/README.md`（远端 2,331 B 四卷导览）· 全部 114 个真实代码修改 · 10 个新 src 模块 · 13 个测试。

### 执行步骤（只需一条命令）

```powershell
# 1) 在 PowerShell 里设置 token（只进环境变量，不落盘、不进命令）
$env:GITHUB_TOKEN = "<你的 fine-grained token，需 Contents: Read and write>"

# 2) 先 dry-run 确认（应显示 add=24 modify=0）
node codelens-run/tmp-push/push-api.mjs

# 3) 真正推送
node codelens-run/tmp-push/push-api.mjs --apply
```

推送内容 = 一个 commit（`parents=[68f01c86]`），只新增 24 个文档路径，**不删除、不修改任何远端文件**。回滚：在 GitHub 上 revert 该 commit 即可。

### 为什么必须由你执行

- 本机 `github.com:443` 的 git 协议不可达（连接重置），只能走 `api.github.com`；
- 该 API 需要写权限 token，而按安全约束我不能把 token 写入文件、命令参数或日志，也无法读取你终端里的环境变量。

