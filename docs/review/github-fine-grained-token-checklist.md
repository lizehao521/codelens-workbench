# fine-grained token 创建清单 · CodeLens 文档推送用

> 用途：只做一件事 —— 把 24 个文档推送到 `lizehao521/codelens-workbench`（Git Data API 增量 patch）。
> 事实来源：GitHub 官方文档《Managing your personal access tokens》（2026-12 读取），关键字段与取值均已对照官方参数表。

---

## 0. 一条捷径（推荐）：点开就是填好的表单

```
https://github.com/settings/personal-access-tokens/new?name=codelens-push-docs&description=CodeLens+docs+push+via+Git+Data+API&target_name=lizehao521&expires_in=30&contents=write
```

打开后：名称、有效期、Contents 权限**已预填**，你只需做两件事 ——
① 在 **Repository access** 选 **Only select repositories** → 勾 `codelens-workbench`；
② 点 **Generate token**。

> 官方支持这种预填链接（参数 `name` / `description` / `target_name` / `expires_in` / `contents` 见文档参数表）。`expires_in` 取 1–366 或 `none`；本例 30。

---

## 1. 逐项勾选清单

| # | 表单字段 | 选什么 | 为什么 / 注意 |
|---|---|---|---|
| 1 | 入口 | `Settings` → `Developer settings` → `Personal access tokens` → **Fine-grained tokens** → `Generate new token` | 不要走 `Tokens (classic)` |
| 2 | **Token name** | `codelens-push-docs` | ≤40 字符；按用途命名，撤销时知道会坏什么 |
| 3 | **Description**（可选） | `CodeLens docs push via Git Data API` | ≤1024 字符 |
| 4 | **Resource owner** | **`lizehao521`**（你自己的账号） | 不要选组织；被策略屏蔽的组织不会出现在列表里 |
| 5 | **Expiration** | **30 days**（够用；也可 90） | 官方范围 **1–366 天**，默认 30；`none`（永不过期）虽允许，但可能被 org/enterprise 的最长寿命策略挡住 —— **不建议选** |
| 6 | **Repository access** | **Only select repositories** → 勾选 **`codelens-workbench`** | 不要选 `All repositories`。注意：fine-grained token **始终**带「所有公开仓库只读」权限，这是设计如此、无法关闭 |
| 7 | **Permissions → Repository permissions → Contents** | **Read and write** | 这是唯一的写权限，覆盖：创建 blob / 建 tree / 建 commit / 更新 ref（我们推送的全部 4 个 API 都靠它） |
| 8 | **Permissions → Repository permissions → Metadata** | **Read**（通常已自动勾上、不可取消） | 任何 fine-grained token 的强制项；`contents` 的 read 已包含读能力，无需额外给 write |
| 9 | 其余所有 Repository permissions | **No access** | 见下节「明确不需要」 |
| 10 | 所有 **Organization permissions** | **No access** | resource owner 是个人账号，本就不显示 |
| 11 | 所有 **Account permissions** | **No access** | 我们只访问仓库，不碰账号级资源 |
| 12 | 提交 | 点 **Generate token** | 个人仓库无需审批；若是组织仓库需填 justification 并由管理员批准（本仓库不需要） |

---

## 2. 明确**不要**勾的权限（勾了就是超范围）

| 权限 | 为什么不需要 |
|---|---|
| `Workflows` | 我们**不推** `.github/workflows/` 下任何文件（推送清单 24 个全是 docs）。若将来要改 workflow，GitHub 会强制要求这一项 |
| `Actions` / `Checks` / `Commit statuses` | 不触发也不读 CI 运行 |
| `Administration` | 不改仓库设置、不改分支保护 |
| `Issues` / `Pull requests` / `Discussions` | 不开 PR、不评论 |
| `Deployments` / `Environments` / `Pages` | 不部署 |
| `Secrets` / `Dependabot secrets` / `Codespaces secrets` | 不写 secret |
| `Packages` | fine-grained 目前也不支持 Packages 访问 |
| 任何 `Organization permissions`（`members` / `organization_administration` 等） | 最小权限原则；本次只写一个仓库的内容 |

---

## 3. 有效期与轮换建议

| 项 | 建议 |
|---|---|
| 首次有效期 | **30 天**（一次推送 + 复验足够；失效即自动作废，降低泄露面） |
| 若需长期复用 | 90 天，并在日历上设「到期前 7 天」提醒 |
| 不要选 | `No expiration` —— 官方虽允许（2024-10 起），但永不过期的 token 最容易被遗忘 |
| 自动清理 | GitHub 会**自动移除一年未使用**的 PAT；`Settings → Fine-grained tokens` 可看 `Last used` |
| 上限 | 每用户最多 **50 个** fine-grained token |
| 用完即撤 | 推送成功后建议直接 `Revoke`；下次需要再生成（30 秒成本） |

---

## 4. 生成后怎么用（不落盘、不进命令历史）

```powershell
# 1) 只进当前会话的环境变量（不要在命令行里写 token 字面量）
$env:GITHUB_TOKEN = "<粘贴 token>"

# 2) 先验一下 token 能读到仓库（应返回 JSON，含 "full_name": "lizehao521/codelens-workbench"）
curl.exe -s -H "Authorization: Bearer $env:GITHUB_TOKEN" https://api.github.com/repos/lizehao521/codelens-workbench

# 3) dry-run：应显示 add=24 modify=0
node codelens-run/tmp-push/push-api.mjs

# 4) 真正推送
node codelens-run/tmp-push/push-api.mjs --apply

# 5) 用完清掉变量
Remove-Item Env:\GITHUB_TOKEN
```

推送内容 = **1 个 commit**（父提交 `68f01c86`），只新增 24 个文档路径；不删除、不修改远端任何文件。回滚 = 在 GitHub 上 revert 该 commit。

---

## 5. 验收与常见坑

| 现象 | 原因 | 处理 |
|---|---|---|
| `403 Resource not accessible by personal access token` | Contents 给了 `read` 而非 `read and write`，或仓库没被选中 | 回 token 设置改权限 / 补选仓库 |
| `404 Not Found`（仓库明明是 public） | token 的 Resource owner 不是该仓库的 owner，或仓库未被选中 | 重选 `lizehao521` + `Only select repositories` → `codelens-workbench` |
| `409 Conflict` / `422` on `PATCH /git/refs` | 远端在你推送期间有了新提交（非快进） | 重跑脚本：它会重新读 `HEAD` 作为 parent |
| 改 workflow 文件被拒 | 缺 `Workflows: write` | 本清单不含 workflow 推送，正常不会遇到 |
| token 创建后被要求「pending approval」 | 仓库属组织且组织开启了审批 | 本仓库是个人账号，不会出现 |

---

## 6. 这份清单的边界

- **只覆盖本次推送**（24 个文档的 Git Data API 写入）。若将来要推代码（10 个 src 模块 + 13 个测试），权限不变（仍是 Contents: RW），但需要先解决类型签名与远端 2.86.6 的兼容问题。
- 权限取值以官方文档参数表为准：`contents` 支持 `read` / `write`；`write` 天然包含 `read`，**不要同时勾两个**。
- `metadata: read` 是 fine-grained token 的强制项（官方示例里 `contents=read` 即自动带 `metadata:read`）。
