# R150-T3 · krsi 工具链：`check:suite-floor` 由 UNEXEC 转实跑 PASS

> 日期：2027-01-02。范围：仅用**仓外便携 Go**（`%TEMP%\r150-go`）构建 `server/krsi` 并实跑两条命令；工作区内不落任何 Go 二进制 / 目录 / 缓存（`git status` 自查无新增）。

## 1. 前置探测（本机确无 Go）

| 探测项 | 读数 |
| --- | --- |
| `go version` | `go: not found`（go 不在 PATH） |
| `C:\Go` | `False`（不存在） |
| `%USERPROFILE%\sdk\go` | `False`（不存在） |
| `C:\Program Files\Go` | 不存在（R150 立项时已探） |
| `https://golang.google.cn/dl/?mode=json` | 可达（HTTP 200，走系统代理） |

结论：本机无 Go 工具链（与立项读数一致），`node server/scripts/check-suite-floor.mjs` 此前 exit 2（前置不可得）。

## 2. 便携 Go 下载 / 解压（仓外临时目录）

- 来源：`https://golang.google.cn/dl/?mode=json` 取最新稳定版 `go1.27.5`。
- 下载文件：`go1.27.5.windows-amd64.zip`
  - URL：`https://golang.google.cn/dl/go1.27.5.windows-amd64.zip`
  - 大小：79,174,232 字节（与 `dl` 元数据 `size` 一致）
  - sha256：`d32fac0b088b92c35df5c230fd5e8a71f3b68c5196c5c53dd349cbcb989e1847`（与 `dl` 元数据 `sha256` 一致，核对 `SHA256_OK`）
- 落盘位置：`%TEMP%\r150-go\`（`curl.exe -L` 下载 + `tar.exe -xf` 解压），**不在仓库工作区**。
- 版本读数：`go version go1.27.5 windows/amd64`（`GO_BIN=%TEMP%\r150-go\go\bin\go.exe`，`GOCACHE=%TEMP%\codelens-go-cache`）。

## 3. 实跑命令与原始输出摘录

### 3.1 `node scripts/run-krsi-conformance.mjs`（`server/` 下，宽松模式）

```
结果：10/10 通过
KRSI_RESULT=PASS
```

退出码：0。构建产物：`%TEMP%\krsi.exe`（4,464,128 字节，conformance 脚本输出到 `os.tmpdir()`）。

### 3.2 `node scripts/check-suite-floor.mjs`（`server/` 下，沿用 `os.tmpdir()/krsi.exe`）

```
[input] fixture=...\server\tests\fixtures\suite-floor-base.json sha256=fd44d506dc19f94cf24762cd3136ebe7b90c7ba3818a73a9ae69949a232f9dc8
  [PASS] 地板变差 + 目标变好 → not_improved
  [PASS] 地板持平 + 目标变好 → improved（不误杀真改进）
  [PASS] 地板与目标同时变差 → not_improved

套件地板门禁：全部 3 项 PASS
```

退出码：0。

## 4. 结论

- `check:suite-floor`（`node server/scripts/check-suite-floor.mjs`）已由 **UNEXEC → 实跑 PASS（3/3，exit 0）**；`run-krsi-conformance.mjs` 10/10 通过（`KRSI_RESULT=PASS`）。
- 便携 Go 全程位于仓外 `%TEMP%`，未入仓、未进工作区；未安装系统级 Go、未改 PATH。
- 限制（如实标注）：Go 是会话级便携目录，重启或清 `%TEMP%` 后失效；下次要复跑需按 §2 重新下载解压，或用既有 `krsi.exe`（同目录）。
- 复现命令（PowerShell，`server/` 下）：

```powershell
$tmp = Join-Path $env:TEMP "r150-go"
curl.exe -L -s -S -o "$tmp\go1.27.5.windows-amd64.zip" "https://golang.google.cn/dl/go1.27.5.windows-amd64.zip"
tar.exe -xf "$tmp\go1.27.5.windows-amd64.zip" -C $tmp
$env:GO_BIN = "$tmp\go\bin\go.exe"; $env:GOCACHE = Join-Path $env:TEMP "codelens-go-cache"
node scripts/run-krsi-conformance.mjs
node scripts/check-suite-floor.mjs
```
