# 部署 Runbook（蓝绿 / 灰度 / 回滚）

> 适用：单机 Docker（Ubuntu 22.04+，1C2G 起），nginx 反向代理 + 双槽容器。
> 脚本：`deploy/blue-green.sh`、`deploy/docker-compose.bluegreen.yml`、`deploy/nginx/codelens.conf`
> 流水线：`.github/workflows/release.yml`（唯一允许的生产变更入口）
> 监控：`docs/devops/MONITORING-ALERTING.md`

## 0. 铁律

1. **生产变更只走 `release.yml`**（tag 或 workflow_dispatch）→ 蓝绿脚本，不手工 `docker compose up`、不手工改 nginx upstream；
2. **禁止 `:latest`**：`blue-green.sh` 会拒绝 `latest`，只接受 `sha-<commit>` 或 `vX.Y.Z`（发布流水线部署 `sha-<commit>`）；
3. **失败自动 fail-closed**：备槽不健康 / nginx reload 失败 / 对外复验失败 → 脚本自动回写原上游并停备槽，活跃槽不受影响；
4. **发布必须可回滚**：`previous` 槽记录始终指向「上一个成功活跃且仍有镜像」的槽位，回滚 = `blue-green.sh rollback`；
5. 生产机上的 `.env`、`.deploy/` 状态只存在于部署机，不入库、不进镜像。

## 1. 拓扑

```
                    ┌──────────────────────────── 部署机（单机）────────────────────────────┐
 公网/内网 ──TLS──▶ │ nginx :8788                                                （TLS/防火墙）│
                    │   ├─ location = /api/health  → upstream codelens_backend（无认证、不进业务日志）│
                    │   └─ location /              → upstream codelens_backend                │
                    │             │（/etc/nginx/conf.d/codelens-upstream.conf，脚本原子替换+reload）│
                    │      ┌──────┴───────┐                                                  │
                    │  blue:8789     green:8790   （都只绑 127.0.0.1，容器内 :8080，uid=1000） │
                    │      └──────┬───────┘                                                  │
                    │   命名卷 codelens_codelens-data     → /app/server/data（SQLite + checkpoint）│
                    │   命名卷 codelens_codelens-workspace→ /app/server/workspace（沙箱根）    │
                    └────────────────────────────────────────────────────────────────────────┘
```

- 镜像：`ghcr.io/<owner>/<repo>:sha-<40位commit>`（CI main 与 release 都推送；release 额外打 `vX.Y.Z`）。
- `/api/health` 关键字段：`status`（ok/degraded）、`version`、`gitCommit`（构建时注入的 SHA 前 7 位）、
  `db.ok`、`sandbox.writable`、`fatals`。
- 状态文件（部署机 `$BASE_DIR/.deploy/`）：
  - `active`：当前承接流量的槽位（`blue`|`green`）
  - `previous`：上一活跃槽（回滚目标）；**首次部署时为空**（没有可回滚版本）
  - `blue.image` / `green.image`：各槽最近一次部署的镜像引用

## 2. 首次部署（一次性）

### 2.1 主机准备

```bash
# 以具备 sudo 权限的部署用户（示例 deploy）登录；Docker 24+ / compose v2 / nginx / curl
sudo install -d -o deploy -g deploy /opt/codelens
# 用受控方式放置部署脚本（推荐：部署用户 git clone 只读凭据的仓库，或 rsync CI 产物）；
# 至少需要以下文件：
#   /opt/codelens/deploy/{blue-green.sh,docker-compose.bluegreen.yml}
#   /opt/codelens/deploy/nginx/{codelens.conf,codelens-upstream.conf}
#   /opt/codelens/deploy/{codelens.env.bluegreen.example}
# 以及 bootstrap 用：
#   /opt/codelens/deploy/monitoring/*（见 MONITORING-ALERTING.md）
sudo chown -R deploy:deploy /opt/codelens
sudo chmod +x /opt/codelens/deploy/blue-green.sh
```

> 部署脚本自身不依赖 git 工作区，只依赖 `deploy/` 目录与 `docker compose`；升级脚本 = 更新 `/opt/codelens/deploy/`（在维护窗口，且先 `bash -n deploy/blue-green.sh`）。

### 2.2 环境变量（含机密）

```bash
sudo -u deploy cp /opt/codelens/deploy/codelens.env.bluegreen.example /opt/codelens/deploy/codelens.env
sudo chmod 600 /opt/codelens/deploy/codelens.env
# 编辑并替换所有 REPLACE_WITH_*：
#   AGENT_APPROVAL_SECRET=$(openssl rand -hex 32)
#   LLM_SERVER_API_KEY=...
# 注意容器内路径：AGENT_DB_PATH=/app/server/data/codelens.db，SANDBOX_ROOT=/app/server/workspace
# 宿主机中继用 host.docker.internal（compose 已加 host-gateway）
```

不要在此文件写 `PORT/HOST` 之外的宿主机路径；容器内 `127.0.0.1` 是容器自身。

### 2.3 nginx

```bash
sudo cp /opt/codelens/deploy/nginx/codelens.conf /etc/nginx/conf.d/codelens.conf
sudo cp /opt/codelens/deploy/nginx/codelens-upstream.conf /etc/nginx/conf.d/codelens-upstream.conf
# 如 8788 对外裸露，请在防火墙只放行 80/443 或在本机前置 TLS 终结（8788 当前是明文 HTTP）
sudo nginx -t && sudo systemctl reload nginx
```

- `/api/health` 的 `location =` 精确匹配关闭 `access_log`，供 blackbox / LB 探活用；
- 若 TLS 由前置代理终结，请把 `PUBLIC_HEALTH_URL` 设为实际入口（见 2.4）。

### 2.4 主机级覆盖（可选）

```bash
cat | sudo -u deploy tee /opt/codelens/.deploy/blue-green.env >/dev/null <<'EOF'
# 覆盖 blue-green.sh 默认值；不写则用默认
# BASE_DIR=/opt/codelens
# UPSTREAM_FILE=/etc/nginx/conf.d/codelens-upstream.conf
# NGINX_RELOAD_CMD=nginx -t -q && nginx -s reload
# PUBLIC_HEALTH_URL=http://127.0.0.1:8788/api/health
# HEALTH_TIMEOUT_S=60
EOF
sudo chmod 600 /opt/codelens/.deploy/blue-green.env
```

### 2.5 sudoers（release.yml 通过 `sudo -n` 调用）

```bash
sudo tee /etc/sudoers.d/codelens-deploy >/dev/null <<'EOF'
# 只允许部署用户无密码执行这两个命令（路径固定，不用通配符）
deploy ALL=(root) NOPASSWD: /opt/codelens/deploy/blue-green.sh
deploy ALL=(root) NOPASSWD: /usr/bin/docker login ghcr.io *
deploy ALL=(root) NOPASSWD: /usr/bin/docker compose *
EOF
sudo chmod 440 /etc/sudoers.d/codelens-deploy
sudo visudo -cf /etc/sudoers.d/codelens-deploy
```

> 若 `which docker` 不是 `/usr/bin/docker`，按 `command -v docker` 的实际路径修改。`docker login` 写的是 root 的 `~/.docker/config.json`，与 `sudo blue-green.sh`（root）共用。

### 2.6 GitHub 仓库配置

Secrets（Settings → Secrets and variables → Actions）：

| Secret | 内容 |
|---|---|
| `DEPLOY_HOST` | 部署机 IP / 域名（SSH 用） |
| `DEPLOY_USER` | SSH 部署用户（示例 `deploy`） |
| `DEPLOY_SSH_KEY` | 部署专用 ed25519 私钥（**只给部署用户**；在主机 `~deploy/.ssh/authorized_keys` 配 `from=`/`restrict` 更佳） |
| `DEPLOY_KNOWN_HOSTS` | `ssh-keyscan -t ed25519 <host>` 的输出（**不要**用 `StrictHostKeyChecking=no`） |

Variables：

| Variable | 默认 | 说明 |
|---|---|---|
| `DEPLOY_PATH` | `/opt/codelens` | 部署目录 |
| `DEPLOY_PUBLIC_URL` | 空 | environment 链接展示用（如 `https://codelens.example.com`） |

Environments：新建 `production` → 勾选 **Required reviewers**（至少 1 人）；可选等待计时器。`deploy` / `rollback` 都挂在该 environment 下，`status` 不需要审批。

生成部署密钥：

```bash
ssh-keygen -t ed25519 -C 'gha-codelens-deploy' -f ./deploy_key -N ''
# 私钥 → DEPLOY_SSH_KEY；公钥 → 追加到部署机 ~deploy/.ssh/authorized_keys
ssh-keyscan -t ed25519 <DEPLOY_HOST>   # 输出 → DEPLOY_KNOWN_HOSTS
rm -f ./deploy_key ./deploy_key.pub    # 上传 secrets 后销毁
```

### 2.7 首次发布

```bash
# 本地/CI：在合并后的 main 提交上创建 tag（版本号与 server/client package.json 一致）
git tag v2.76.0 && git push origin v2.76.0
```

触发 `release.yml`：preflight 校验 tag/版本/main 祖先/`ci-gate` success → build-push → 进入 `production`
审批 → SSH 执行 `blue-green.sh deploy`。首次部署时 `active` 为空 → 脚本把 `green` 视作当前活跃（未运行、无镜像记录），
启动 `blue`（8789）→ 健康 → 切 upstream 到 8789 → 复验 → 写 `active=blue`、清空 `previous`、停 `green`。

也可在 Actions → **Release & Deploy** → Run workflow 选择 `mode=deploy`、`ref=v2.76.0` 触发同样的流程。

## 3. 日常发布流程

1. 改动合并到 `main`，`ci-gate` 绿；
2. 按 SemVer 更新 `server/package.json` 与 `client/package.json` 版本并提交（`preflight` 强校验两者与 tag 一致）；
3. 打 tag `vX.Y.Z` 并 push（或手动触发 `release.yml` 指定该 tag）；
4. `production` 审批人核对：tag、CI 结论、Trivy 结果，通过审批；
5. 脚本执行：拉镜像 → 起备槽 → 备槽 `status=ok` → 原子替换 upstream + `nginx -t && reload` → 经 nginx 复验（`status=ok` 且 `gitCommit` 前缀匹配 `--expect-commit`）→ 写状态 → 停旧槽；
6. 发布后在部署机/监控确认（见 §5）。

## 4. 回滚

### 4.1 通过流水线（推荐）

Actions → **Release & Deploy** → Run workflow → `mode=rollback` → `production` 审批通过。
远端执行：

```bash
sudo -n /opt/codelens/deploy/blue-green.sh rollback
```

脚本行为：读 `previous` 槽与 `previous.image` → `up -d --force-recreate` 备槽 → 等健康（必须 `status=ok`）→
切 upstream → 对外复验（不带 commit 校验）→ 交换 `active`/`previous`。任何一步失败即 `die`，原活跃槽保持服务。

### 4.2 部署机排障时的手动命令（仅限事故应急，事后仍需补记录）

```bash
# 查看状态（只读）
sudo /opt/codelens/deploy/blue-green.sh status
# 手工回滚（与流水线等价）
sudo /opt/codelens/deploy/blue-green.sh rollback
# 确认对外版本
curl -sS http://127.0.0.1:8788/api/health
cat /opt/codelens/.deploy/active /opt/codelens/.deploy/previous
```

### 4.3 回滚验证

```bash
curl -sS http://127.0.0.1:8788/api/health | python3 -m json.tool
# 期望：status=ok；gitCommit 等于 previous 镜像 sha-<commit> 的前 7 位
sudo docker ps --filter name=codelens- --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'
# 期望：仅 active 槽在运行（旧槽容器已停，镜像仍在本地可秒级切回）
```

回滚后 15 分钟内观察：`/api/health`、`fatals` 计数、错误日志、Agent 请求成功率（见监控文档）。

## 5. 发布后验证清单

- [ ] `curl -s http://127.0.0.1:8788/api/health` → `status=ok`、`gitCommit` 为新提交前 7 位、`db.ok=true`、`sandbox.writable=true`
- [ ] Actions `release.yml` 全绿，`deploy` 日志显示「切换成功：active=...」
- [ ] 部署机 `blue-green.sh status`：active/previous/image 与预期一致
- [ ] 监控：`codelens_health_ok == 1`、`codelens_health_commit_mismatch == 0`、`fatals` 无新增
- [ ] 冒烟：打开页面一次、发起一次 Agent 工具调用（只读工具）、检查 SSE 流与审批条
- [ ] 观察 10–15 分钟无 P1 告警后收尾；若异常 → `mode=rollback`

## 6. 灰度（Canary，可选进阶）

默认发布是原子蓝绿（切流即 100%）。需要降低风险时，在**维护窗口**按槽位灰度（脚本需候选槽已是新镜像且健康）：

```bash
# 1) 确认当前 active 与备槽
sudo /opt/codelens/deploy/blue-green.sh status
# 2) 手工把备槽起成新镜像（示例：active=blue，则候选槽为 green；CODELENS_IMAGE 用 sha 标签）
cd /opt/codelens
sudo -E CODELENS_IMAGE='ghcr.io/lizehao521/codelens-workbench:sha-<commit>' \
     CODELENS_ENV_FILE=/opt/codelens/deploy/codelens.env \
     docker compose -f deploy/docker-compose.bluegreen.yml up -d --no-deps --force-recreate codelens-green
# 3) 分步放量：5% → 观察 → 25% → 50% → 100%
sudo /opt/codelens/deploy/blue-green.sh canary --slot green --percent 5
# 观察 10 分钟（错误率/延迟/健康），再推进；异常立即：
sudo /opt/codelens/deploy/blue-green.sh rollback   # previous 仍是 blue，切回 100%
# 4) 全量切换（脚本会切 upstream 并停旧槽）
sudo /opt/codelens/deploy/blue-green.sh switch --slot green --expect-commit <full-sha>
```

> 灰度使用 `least_conn` + 权重；nginx 按连接数分配，不保证字节级比例。会话型 SSE 长连接会偏向已有连接，观察指标时以**新请求**为准。

## 7. 密钥轮换

| 密钥 | 位置 | 轮换步骤 |
|---|---|---|
| `AGENT_APPROVAL_SECRET` | 部署机 `deploy/codelens.env` | 生成新值 `openssl rand -hex 32` → 更新 env → 走一次正常蓝绿发布（新容器读取新 env）；**轮换会使未决审批 token 失效**（用户需重新发起审批） |
| `LLM_SERVER_API_KEY` / 上游凭据 | 同上 | 上游轮换 → 更新 env → 蓝绿发布；旧槽停机即不再持有旧密钥 |
| `DEPLOY_SSH_KEY` | GitHub Secret + 主机 `authorized_keys` | 生成新 keypair → 新公钥加入 `authorized_keys` → 更新 `DEPLOY_SSH_KEY` → 用 `mode=status` 验证 → 移除旧公钥 |
| GHCR 拉取凭据 | 无常驻密钥：每次发布用 `GITHUB_TOKEN` 在远端 `docker login --password-stdin` | 无需轮换；若怀疑泄露，撤销对应 PAT / 重新审批 environment |
| 监控 token / Alertmanager webhook | 监控机 | 按安全策略季度轮换，不入库 |

## 8. 备份与恢复（数据卷）

```bash
# 备份（在线；SQLite WAL 可能不一致，务必在低峰或短暂停写窗口执行）
mkdir -p /opt/codelens/backups
sudo docker run --rm \
  -v codelens_codelens-data:/data:ro \
  -v /opt/codelens/backups:/backup \
  alpine:3.20 tar czf /backup/codelens-data-$(date +%F-%H%M).tgz -C /data .
# 建议每天一次（cron/systemd timer），保留 14 天；同时备份 deploy/codelens.env（加密存放）
```

恢复（**破坏性操作，必须先确认**）：

1. 确认要恢复的时间点与备份文件；通知相关用户停用；
2. `sudo /opt/codelens/deploy/blue-green.sh status` 记录当前 active；停两个槽：
   `sudo docker stop codelens-blue codelens-green`；
3. 用备份覆盖卷内容（先把现卷另存一份再覆盖，便于二次回退）：
   ```bash
   sudo docker run --rm -v codelens_codelens-data:/data -v /opt/codelens/backups:/backup alpine:3.20 \
     sh -c 'rm -rf /data/* && tar xzf /backup/<file>.tgz -C /data'
   ```
4. 启动 active 槽（`sudo -E CODELENS_IMAGE=$(cat .deploy/$(cat .deploy/active).image) ... docker compose up -d codelens-<active>`）→ `curl /api/health` 确认 `db.ok=true` → 观察；
5. 如恢复后仍异常，走 `blue-green.sh rollback` 或从第 2 步的另存卷回退。

> 恢复期间上游不健康时 nginx 会 502；请把「停写窗口」安排在维护窗口，并提前把告警静默。

## 9. 故障排查

| 现象 | 可能原因 | 处理 |
|---|---|---|
| 发布日志「备槽健康检查超时」 | 镜像启动崩溃（缺依赖/环境变量错/端口冲突） | `sudo docker logs codelens-<standby>`；常见：`ERR_MODULE_NOT_FOUND typescript`（旧镜像，已修：typescript 移入 dependencies）、`AGENT_DB_PATH` 写了宿主路径、宿主内存不足 OOM（`dmesg -T | tail`） |
| 「切换上游失败，已回写原配置」 | `nginx -t` 不过或 reload 失败 | `sudo nginx -t`；检查 `/etc/nginx/conf.d/codelens-upstream.conf` 是否被手工改坏；修复后重跑发布 |
| 「对外复验失败」 | commit 校验不匹配（镜像缺 `GIT_COMMIT` build-arg）或 reload 未生效 | `curl 127.0.0.1:8788/api/health` 对比 `gitCommit`；确认流水线 build 步骤带 `build-args: GIT_COMMIT=${{ github.sha }}` |
| 发布成功但访问 502 | 旧槽被停、nginx 仍指旧端口 / upstream 文件未替换 | `cat /etc/nginx/conf.d/codelens-upstream.conf` 与 `.deploy/active` 对照；`nginx -t && nginx -s reload` |
| 容器 `Permission denied` 写 DB/workspace | 卷属主不是 uid 1000（旧卷被 root 创建） | `sudo docker run --rm -v codelens_codelens-data:/data alpine chown -R 1000:1000 /data`（workspace 同理） |
| 回滚 `die: 没有 previous 记录` | 首次部署或此前无成功活跃槽 | 直接按 §3 重新部署上一版本镜像（`sha-<old>`），或从 GHCR 拉旧 tag |
| 磁盘被 checkpoint/日志写满 | 未启用 prune 或日志无轮转 | 清理旧镜像 `docker image prune`、checkpoint 策略检查、配置 docker `json-file max-size`；见监控文档 R8 |

## 10. 附：脚本状态机速查

```
状态: .deploy/{active, previous, blue.image, green.image}
deploy  : standby=other(active) → pull/up standby → wait_healthy(standby) → 备份 upstream → 写 standby upstream + reload
          → verify_public(expect_commit) → 成功: active=standby, previous=旧active(若有镜像), 停旧active
                                        → 失败: 回写 upstream + reload + 停 standby + exit 1（active 不变）
rollback: prev=previous → up -d prev(image) → wait_healthy(prev) → 写 prev upstream + reload → verify_public
          → 成功: active=prev, previous=旧active
canary  : 要求候选槽已健康且非 active → 写 least_conn 双 server weight → 人工观察推进/rollback
switch  : 要求目标槽健康 → 切单 upstream + 复验 → 更新 active/previous → 停旧槽
```
