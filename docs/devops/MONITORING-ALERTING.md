# 监控、告警与 SLO Runbook

> 配套文件：`deploy/monitoring/health-probe.sh`、`codelens-health-probe.{service,timer}`、
> `prometheus-rules.yml`、`blackbox.yml`、`prometheus-scrape.example.yml`
> 关联：`DEPLOY-RUNBOOK.md`（发布/回滚）、`CI-CD-PIPELINE.md`（流水线）

## 1. 先定 SLO，再建告警

| SLI | SLO（月度） | 测量方式 | 错误预算（30 天） |
|---|---|---|---|
| 可用性：`/api/health` 返回 2xx 且 `status=ok` | **99.5%** | 本机探针 30s 一次（`codelens_health_ok`）+ 外网 blackbox 30s 一次（`probe_success`） | 约 **3 小时 39 分** 不可用 |
| 健康接口延迟 p95 | **< 1s**（本机）/ < 1.5s（外网） | `codelens_health_probe_duration_seconds`、`probe_duration_seconds` | —（延迟告警为 warning） |
| 进程致命错误 | **0 次/天** | `increase(codelens_health_fatals_total{kind="total"}[1d])` | 任何新增即告警（warning） |
| 数据库/沙箱自检 | 始终 `db.ok=true`、`sandbox.writable=true` | `/api/health` 字段转 gauge | 每次失败都消耗可用性预算 |

**错误预算策略**：

- 预算消耗 > 50%：冻结非紧急发布，优先修稳定性问题（由值班/负责人决定）；
- 预算耗尽（当月不可用 > 3h39m）：进入事故复盘（无责），产出至少 1 项可验证改进后才恢复常规发布；
- 任何 `critical` 告警都意味着正在消耗预算 → 必须有人认领（ack）并在 5 分钟内开始处理。

> 单机 1C2G 部署没有冗余副本，99.5% 已需要每月计划内窗口 ≤ 2 次；蓝绿发布把计划内中断压到秒级
> （nginx reload + 备槽预热），是达成该 SLO 的关键。

## 2. 监控架构（零改应用代码）

应用没有原生 `/metrics`，但 `/api/health` 已包含关键黄金信号。我们通过**主机侧探针 + node_exporter textfile**
把健康字段转成 Prometheus 指标，再加 blackbox 外网探测：

```
cron/systemd timer (30s)
  └─ deploy/monitoring/health-probe.sh ──curl──▶ nginx :8788/api/health ──▶ active 槽容器
        │ 写 textfile（原子 rename）
        ▼
/var/lib/node_exporter/textfile_collector/codelens_health.prom
        │ 被 node_exporter (:9100, --collector.textfile.directory=...) 读取
        ▼
Prometheus :9090 ──rule_files──▶ prometheus-rules.yml ──▶ Alertmanager ──▶ 值班通道
        ▲
blackbox_exporter :9115 ──外网 GET──▶ https://codelens.example.com/api/health（body 必须含 "status":"ok"）
```

安装步骤（部署机）：

```bash
# 1) node_exporter 开启 textfile collector（示例用 systemd 单元；已有则加启动参数）
#    ExecStart=/usr/local/bin/node_exporter \
#      --collector.textfile.directory=/var/lib/node_exporter/textfile_collector
sudo install -d -m 0755 /var/lib/node_exporter/textfile_collector

# 2) 安装探针脚本与定时器
sudo install -m 0755 /opt/codelens/deploy/monitoring/health-probe.sh /opt/codelens/deploy/monitoring/health-probe.sh
sudo install -m 0644 /opt/codelens/deploy/monitoring/codelens-health-probe.service /etc/systemd/system/
sudo install -m 0644 /opt/codelens/deploy/monitoring/codelens-health-probe.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now codelens-health-probe.timer

# 3) 自检：先 dry-run 看指标，再看写盘文件与定时器
HEALTH_URL=http://127.0.0.1:8788/api/health /opt/codelens/deploy/monitoring/health-probe.sh --dry-run | head -20
systemctl list-timers codelens-health-probe.timer
cat /var/lib/node_exporter/textfile_collector/codelens_health.prom

# 4) Prometheus：合并 prometheus-scrape.example.yml，规则文件指向 prometheus-rules.yml
sudo cp /opt/codelens/deploy/monitoring/prometheus-rules.yml /etc/prometheus/codelens-rules.yml
promtool check rules /etc/prometheus/codelens-rules.yml   # 有 promtool 时必跑
sudo systemctl reload prometheus

# 5) blackbox：复制 blackbox.yml 到 /etc/blackbox_exporter/blackbox.yml，把探测目标换成真实公网入口后重启
```

**OpenTelemetry/日志补齐（建议下一步）**：当前错误率/请求延迟的**请求级**指标缺失。可选方案：
nginx 增加 JSON access log（`$status`、`$request_time`、`$upstream_response_time`）→ Promtail → Loki →
Grafana 面板看 5xx 比例与 p95；或在应用层加带鉴权的 `/metrics`（`prom-client`）。在此之前，SLO 以
`/api/health` 的合成探测为准，并明确标注该口径。

## 3. 指标字典

| 指标 | 类型 | 来源 | 含义 |
|---|---|---|---|
| `codelens_health_probe_success` | gauge | health-probe.sh | 1=GET /api/health 返回 2xx 且 JSON 可解析 |
| `codelens_health_ok` | gauge | 同上 | 1=`status=="ok"`（degraded=0） |
| `codelens_health_probe_duration_seconds` | gauge | 同上 | 本机探测耗时 |
| `codelens_health_db_ok` | gauge | 同上 | `db.ok` |
| `codelens_health_sandbox_writable` | gauge | 同上 | `sandbox.writable` |
| `codelens_health_commit_checked` | gauge | 同上 | 1=active 槽镜像有 `:sha-<hex>` 标签可校验 |
| `codelens_health_commit_mismatch` | gauge | 同上 | 1=运行中 `gitCommit` 与 active 槽 sha 标签不一致 |
| `codelens_health_fatals_total{kind="uncaughtException\|unhandledRejection\|total"}` | gauge（计数器快照） | 同上 | 进程级未捕获异常计数（`/api/health.fatals`） |
| `codelens_health_last_probe_timestamp_seconds` | gauge | 同上 | 最近一次探测时间戳 |
| `codelens_health_info{version,commit,active_slot,expected_commit}` | info | 同上 | 运行版本/提交/槽位标签（看板/关联用） |
| `probe_success{job="blackbox-codelens"}` | gauge | blackbox_exporter | 外网探测是否成功（200 且 body 含 `"status":"ok"`） |
| `probe_duration_seconds{job="blackbox-codelens"}` | gauge | 同上 | 外网探测总耗时 |
| `node_filesystem_avail_bytes` / `node_filesystem_size_bytes` / `node_filesystem_files_free` | gauge | node_exporter | 磁盘/inode 饱和度 |
| `node_memory_MemAvailable_bytes` / `node_memory_MemTotal_bytes` | gauge | node_exporter | 内存饱和度 |

说明：`codelens_health_fatals_total` 是**快照式 gauge**（不是 Prometheus counter），所以告警用 `increase()` 计算窗口内增量
（Prometheus 对单调递增 gauge 的 `increase` 行为与 counter 等价，计数归零只在进程重启时发生；重启后从 0 增长会被计入，
属于可接受的保守告警）。

## 4. 告警规则一览（`prometheus-rules.yml`）

| 告警 | 条件 | 级别 | for | 含义 / 第一动作 |
|---|---|---|---|---|
| `CodeLensProbeMissing` | `absent_over_time(codelens_health_probe_success[10m])` | critical | 5m | 探针/定时器/node_exporter 停了 → R1 |
| `CodeLensHealthEndpointDown` | `codelens_health_probe_success == 0` | critical | 1m | 健康接口不可达/非 JSON → R2 |
| `CodeLensHealthDegraded` | `codelens_health_ok == 0 and probe_success == 1` | critical | 2m | `/api/health` 报 degraded → R3 |
| `CodeLensDbUnhealthy` | `codelens_health_db_ok == 0` | critical | 2m | 数据库自检失败 → R3 |
| `CodeLensCommitMismatch` | `commit_checked==1 and commit_mismatch==1` | critical | 3m | 运行版本 ≠ active 槽记录 → R4 |
| `CodeLensFatalErrors` | `increase(fatals_total{kind="total"}[15m]) > 0` | warning | 1m | 未捕获异常增长 → R5 |
| `CodeLensSandboxNotWritable` | `sandbox_writable == 0` | warning | 5m | 沙箱不可写 → R6 |
| `CodeLensHealthResponseSlow` | `probe_duration_seconds > 1` | warning | 5m | 本机健康探测 >1s → R7 |
| `CodeLensPublicProbeFailed` | `probe_success{job="blackbox-codelens"} == 0` | critical | 2m | 外网入口不可用 → R2（先区分本机 vs 入口） |
| `CodeLensPublicLatencyHigh` | `probe_duration_seconds{job="blackbox-codelens"} > 1.5` | warning | 5m | 外网探测变慢 → R7 |
| `CodeLensDiskAlmostFull` | 根分区可用 < 15% | warning | 10m | 磁盘压力 → R8 |
| `CodeLensDiskCritical` | 根分区可用 < 5% | critical | 5m | 磁盘紧急 → R8 |
| `CodeLensMemoryPressure` | 内存使用率 > 90% | warning | 10m | 1C2G 内存压力 → R8 |
| `CodeLensInodePressure` | inode 可用 < 10% | warning | 10m | inode 耗尽 → R8 |

别名：`CodeLensHealthDegraded` / `CodeLensDbUnhealthy` 同属「degraded 类」；`CodeLensPublicProbeFailed` 与
`CodeLensHealthEndpointDown` 同时触发时按 R2 的「本机正常/异常」分支处理。

Alertmanager 路由示例：

```yaml
route:
  receiver: chat-warning
  group_by: [alertname, service]
  group_wait: 30s
  group_interval: 5m
  repeat_interval: 4h
  routes:
    - matchers: [severity="critical"]
      receiver: pager-critical
      repeat_interval: 30m
      continue: false
receivers:
  - name: chat-warning
    webhook_configs: [{ url: 'https://chat.example.com/hook/warning' }]
  - name: pager-critical
    webhook_configs: [{ url: 'https://chat.example.com/hook/critical' }]
```

## 5. Runbooks

### R1 探针失联 / 告警链路自检

**症状**：`CodeLensProbeMissing`；Grafana 上 `codelens_health_*` 无数据；但正常时 curl 有返回。

1. 部署机上确认探针能否手工跑：
   `HEALTH_URL=http://127.0.0.1:8788/api/health /opt/codelens/deploy/monitoring/health-probe.sh --dry-run | head`
2. 看定时器：`systemctl list-timers codelens-health-probe.timer`、`journalctl -u codelens-health-probe -n 50`；
3. 看 textfile 是否在写：`ls -l /var/lib/node_exporter/textfile_collector/codelens_health.prom`（时间戳应 <45s）；
4. 看 node_exporter 是否带 textfile 参数：`systemctl cat node_exporter | grep textfile` / `curl -s :9100/metrics | grep codelens_health_probe_success`；
5. 看 Prometheus target：`curl -s :9090/api/v1/targets | jq '.data.activeTargets[] | select(.labels.job=="node")'`；
6. 修复后手工 `systemctl start codelens-health-probe.service` 触发一次，确认指标恢复；**这条告警本身是监控失明，优先级等同 critical**。

### R2 健康接口不可用

**症状**：`CodeLensHealthEndpointDown`（本机探针失败）和/或 `CodeLensPublicProbeFailed`（外网失败）。

1. 先分层定位：
   - 本机 `curl -sS -m 3 http://127.0.0.1:8788/api/health`；
   - 直连 active 槽：读 `.deploy/active` 与端口（blue=8789/green=8790），`curl -sS -m 3 http://127.0.0.1:8789/api/health`；
   - 外网 `curl -sS -m 5 https://<公网入口>/api/health`。
2. **本机直连槽正常、但 8788 失败** → nginx 问题：`nginx -t`、`cat /etc/nginx/conf.d/codelens-upstream.conf`（是否指向正确端口）、
   `systemctl status nginx`、`journalctl -u nginx -n 100`；修 upstream 后 `nginx -s reload`；若 upstream 被写错，重跑
   `sudo /opt/codelens/deploy/blue-green.sh switch --slot $(cat .deploy/active)` 或按状态重写。
3. **直连槽也失败** → 容器问题：`sudo docker ps -a --filter name=codelens-`、`sudo docker logs --tail 200 codelens-<active>`、
   `sudo docker inspect codelens-<active> --format '{{.State.OOMKilled}} {{.State.ExitCode}}'`、`free -m`、`df -h`。
   - 容器 OOM/崩溃循环：先确认资源（`docker stats --no-stream`、`dmesg -T | tail -50`），必要时 `docker restart` 或直接
     **回滚上一版本**（`release.yml mode=rollback`）；
   - 启动报错是配置类（如 `AGENT_DB_PATH` 错误、缺依赖）：修 env/镜像后重新发布，不手工改容器。
4. **外网失败但本机正常** → 入口链路：TLS 证书（`openssl s_client -connect host:443 -servername host`）、防火墙/安全组、
   反代/DNS；若是 blackbox body 校验失败而 curl 200：检查 `/api/health` 是否 `degraded`（转 R3）。
5. 恢复后确认 `curl` 返回 `status=ok`，并观察 5 分钟无重复告警。

### R3 健康接口返回 degraded

**症状**：`CodeLensHealthDegraded` 或 `CodeLensDbUnhealthy`；`/api/health` 中 `status:"degraded"`。

1. 抓完整响应：`curl -sS http://127.0.0.1:8788/api/health | python3 -m json.tool`，记录 `db.ok`/`db.missingTables`/
   `sandbox.writable`/`fatals`。
2. **db.ok=false**：
   - 磁盘满/只读 → 按 R8 释放空间；`df -h`、`mount | grep ' / '`；
   - 权限/属主（容器 uid=1000）→ `sudo docker exec <active> ls -ld /app/server/data`；需要 chown 用一次性 alpine 容器
     （`chown -R 1000:1000 /data`），不要在运行容器里手工改；
   - SQLite 损坏：看日志 `journalctl`/`docker logs` 中 `SQLITE_` 错误；从备份恢复（DEPLOY-RUNBOOK §8，破坏性操作需确认）。
3. **sandbox.writable=false** → 同权限/磁盘排查；`docker volume inspect codelens_codelens-workspace`。
4. 若是新发布后立即 degraded → **先回滚**（`release.yml mode=rollback`），保留现场日志后再分析；不要长时间让服务降级运行。

### R4 版本不一致（commit mismatch）

**症状**：`CodeLensCommitMismatch`；`codelens_health_info` 的 `commit` ≠ `expected_commit`。

1. 读 `.deploy/active` 与 `.deploy/<slot>.image`，与 `/api/health` 的 `gitCommit` 对照；
2. 可能原因：
   - 镜像构建未传 `GIT_COMMIT` build-arg（`gitCommit=unknown`）→ 检查 release/ci workflow 的 build-args；
   - 有人手工改过 nginx upstream / 手工 `docker run` 了旧镜像 → 禁止；用 `blue-green.sh switch`/重新发布纠正；
   - 状态文件损坏（人工编辑/磁盘故障）→ 以实际运行容器镜像为准，重跑一次 `deploy --image <实际镜像> --expect-commit <完整sha>` 收敛状态；
3. 纠正后确认 `codelens_health_commit_mismatch == 0`；记录是否属于违规手工操作（复盘）。

### R5 进程致命错误计数增长

**症状**：`CodeLensFatalErrors`（`fatals.total` 15 分钟内增长 >0）。

1. `docker logs --since 30m codelens-<active>` 找 `uncaughtException` / `unhandledRejection` 堆栈；
2. 保存日志片段；确认是否与某次发布/某类请求相关（最近发布 1 小时内 → 评估回滚）；
3. 这是代码缺陷信号：建 issue 附堆栈与复现路径，按「修测试/加回归用例」流程处理；不要在线上手工 patch；
4. 若 `fatals` 持续增长且功能受影响，按 R2 回滚止损。

### R6 沙箱不可写

**症状**：`CodeLensSandboxNotWritable`；Agent 文件类工具大面积失败。

1. `df -h` / `df -i` 是否满（→ R8）；`docker volume inspect codelens_codelens-workspace`；
2. `sudo docker exec <active> sh -c 'id; ls -ld /app/server/workspace; touch /app/server/workspace/.probe && rm /app/server/workspace/.probe'`；
3. 属主不是 1000 → 用一次性容器 `chown -R 1000:1000 /workspace`（先停写/维护窗口）；
4. 只读挂载/磁盘只读 → `dmesg -T | grep -i 'read-only\|I/O error'`，必要时重启/切盘；
5. 恢复后 `/api/health` 的 `sandbox.writable=true`，再让用户重试任务。

### R7 延迟升高

**症状**：`CodeLensHealthResponseSlow` 和/或 `CodeLensPublicLatencyHigh`。

1. 区分层：本机探针慢 vs 外网慢（外网慢而本机快 → 网络/TLS/入口反代）；
2. 本机慢：`top`/`docker stats --no-stream` 看 CPU/内存；1C2G 上并发 Agent 过多或大 checkpoint 写入；
3. 检查是否在发布/备份/checkpoint 清理窗口；`df -h`、`iostat -x 1 5`（若装有 sysstat）看 IO；
4. 看 `docker logs` 是否有长任务/重试风暴；必要时 `AGENT_MAX_CONCURRENT=1` 保持、限制入口流量；
5. 持续 > 15 分钟且 SLO 受影响 → 回滚最近变更；**禁止**通过调大探针超时/删除告警来「解决」。

### R8 宿主资源压力

**症状**：磁盘 <15%（critical <5%）/ 内存 >90% / inode <10%。

1. 定位大占用：`du -xh --max-depth=1 / | sort -h | tail`、`docker system df`、`journalctl --disk-usage`；
2. 安全清理（示例，按实际确认）：`docker image prune -a -f --filter 'until=720h'`（保留近期 sha 镜像供回滚）、
   `journalctl --vacuum-time=14d`、清理 `/opt/codelens/backups` 超过 14 天的归档、临时目录 `/tmp`；
3. **不要删除** `codelens_codelens-data` 卷内 SQLite/checkpoint 文件来腾空间（除非按数据保留策略并通过 prune 接口）；
4. 内存压力：确认是否双槽同时运行（`docker ps`），`switch`/发布失败残留的备槽应停掉；`AGENT_MAX_CONCURRENT` 是否被改大；
5. 根因处理（扩容磁盘 / 配置日志轮转 / 检查 checkpoint 保留策略）后再恢复发布；磁盘 <5% 时优先止损：暂停新任务、仅保留只读查询。

## 6. 看板查询（Grafana/PromQL）

```promql
# 近 1 小时健康可用率（SLO 30 天视图可把窗口换成 30d，用 avg_over_time）
codelens:health_availability:ratio_1h

# 当前本机/外网探测成功率
codelens_health_ok
probe_success{job="blackbox-codelens"}

# 健康探测耗时
max_over_time(codelens_health_probe_duration_seconds[5m])
avg_over_time(probe_duration_seconds{job="blackbox-codelens"}[5m])

# fatal 速率（每小时）
increase(codelens_health_fatals_total{kind="total"}[1h])

# 根分区使用率 / 内存使用率
100 * (1 - node_filesystem_avail_bytes{mountpoint="/"} / node_filesystem_size_bytes{mountpoint="/"})
100 * (1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes)

# 运行版本与槽位（表格/状态面板）
codelens_health_info
```

## 7. 演练与自检

- **告警自检**（每季度）：在维护窗口临时把探针 `HEALTH_URL` 指向关闭端口，确认 `CodeLensHealthEndpointDown`
  在 1–2 分钟内触发、通知到达值班；恢复后告警自动 resolved。同步演练一次 `release.yml mode=rollback`。
- **指标自检**（每次发布后）：§5 的「发布后验证清单」+ `codelens_health_commit_mismatch == 0`。
- **复盘**：任何 critical 告警结束后 48 小时内产出无责复盘（时间线、根因、影响、改进项、负责人/截止日期），
  改进项需落到本仓库或部署脚本（可验证），不接受「下次注意」。
