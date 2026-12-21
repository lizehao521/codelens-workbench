# 安全说明

## 设计边界（BYOK）

- API Key **仅存浏览器 localStorage**；服务端不落库、不记日志，仅在请求时由前端透传
- 默认仅监听 `127.0.0.1`。服务带高危工具（`sys.exec`）与恢复码端点——**暴露到局域网/公网前请自重**，容器部署需显式设 `HOST=0.0.0.0`
- 三档审批（soft / hard / two_step）+ 签名审批通道；`sys.exec`、MCP 无快照等高风险操作默认人审
- MCP 连接器未连接时对模型完全不可见（AC-12）；连接器 token 只读

## 已知边界（诚实披露，不误读为能力）

- 覆盖写无写前自动备份（AC-04 仅要求覆盖前弹确认）——依赖用户自行版本管理
- CHECKPOINT_ENABLED 默认关闭；回滚/多代回退冻结中
- 完整已知边界清单见 [docs/agent/CODELENS-MANUAL.md](docs/agent/CODELENS-MANUAL.md) 与 spec 已知坑章节

## 报告漏洞

通过 GitHub issue（private issue）或直接联系仓库维护者。请勿在公开 issue 中贴 Key、token 或沙箱路径明细。
