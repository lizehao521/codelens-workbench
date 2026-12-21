# 发布手册

## 前置

- 版本号四包一致：根 / server / client / desktop 的 `package.json`（`version-consistency` 用例守）
- CHANGELOG 先切段：`[Unreleased]` → `[x.y.z] - YYYY-MM-DD`
- 该提交在 main 上且 CI 绿

## 打 tag 发布

```bash
git tag vX.Y.Z
git push origin vX.Y.Z        # 触发 .github/workflows/release.yml
```

流水线三段：**preflight**（tag 准入：版本一致 + CI 绿）→ **build-push**（GHCR 不可变 `sha-<commit>` 标签 + provenance/SBOM + Trivy 门禁）→ **deploy**（`production` 环境人工审批 → SSH 调 `blue-green.sh` 蓝绿切流）。

## 铁律

- 生产镜像只用 `sha-<commit>` 不可变标签，禁止 `latest`
- 只有 vX.Y.Z tag 指向 main 历史中的提交才允许构建
- 部署脚本 fail-closed：备槽不健康或切流后复验失败，自动回写原上游并停备槽

## 回滚

`workflow_dispatch` → `mode=rollback`（等价在部署机执行 `blue-green.sh rollback`，秒级切回上一活跃槽）；`mode=status` 只读查槽位。

部署机配置（Secrets / Variables / Environments）见 [DEPLOY-RUNBOOK.md](DEPLOY-RUNBOOK.md)。
