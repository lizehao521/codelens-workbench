# 双开 CodeLens + 自主 RSI 独立一轮（轮 124）· 状态记录

> 记录时间：2026-12-28 · 指令：用户「现在启动双开 + 自主 RSI 一轮（无上限 token，择优上一轮遗留），你负责记录与汇报进度」
> 关联：`docs/agent/DUAL-CODELENS-RSI-2026-12-03.md`（双开先例）· `scripts/start-dual-codelens.ps1`（一键脚本）

## 一、双开实例（已完成，health ok）

| 实例 | 端口 | 模型 | DB | Sandbox | 版本 | 状态 |
|---|---|---|---|---|---|---|
| A 建设者 | 8080 | `group/group-2` | `server/data/codelens.db` | `server` | 2.88.7 | health ok · pid 86048 · db ok（39 tables）· 32 tools |
| B 红队/复核 | 8081 | `group/group` | `server/data/codelens-b.db` | `server/workspace` | 2.88.7 | health ok · pid 102240 · db ok（37 tables）· 32 tools |

- 共用上游 magpie `http://127.0.0.1:3425/v1`。
- 启动方式：`scripts/start-dual-codelens.ps1` 弹 PowerShell 窗口（窗口不持久，先例已注明）；**实际以稳定后台进程运行**（bash b444a853=A、8bc3d257=B，runtime 生命周期）。
- 当前 8080/8081 均在 LISTENING。

## 二、自主 RSI 独立一轮（轮 124，运行中）

- 驱动：`codelens-run/round_dual_one.py`（独立版，BACKLOG=`backlog_dual.json`、DONE=`round_dual_done.json`，不与 20 轮驱动共用文件）。
- 轮次：**124**（独立于 20 轮任务 104-123）。
- backlog：**19 条**当前遗留（取自轮 120 记录 ⑦ 节；R99-C3 `.env*` 禁写已排除；R84-C1/R99-C2/R100-C2/R83-C5/R98-C2 已授权、R99-C2/R100-C2 tag 已补齐可闭环）。
- 模型：`group/group-2`（A 实例同款）；无上限 token（ROUNDS_CAP=150）；ATTEMPTS=3。
- 运行：bash **879078e5**（runtime）；启动日志 `START r124 (k=1) backlog=19` → `NEW r124 model=group/group-2` → **RETRY 1 after 8s; last: <Response [429]>**（magpie 上游 429 限流，因 20 轮驱动 `f770c01a` 也在用 group/group-2 重载；驱动会自动重试）。
- 落盘产物（完成时）：`docs/review/round124-rsi-round.md` + 主日志节 + `backlog_dual.json`。

## 三、20 轮驱动（f770c01a）当前进度

- **轮 121（第 18/20）进行中**；轮 120 已收口（`ea191c4` R120-C1 增强 + `9ce0ab4` 记录 + `f7c556a` 回填）。
- 剩余：轮 121（进行中）+ 122 + 123（2 轮待跑）。
- tag 已补齐（30 个 v2.78.1-v2.88.7）→ R99-C2/R100-C2 可闭环。

## 四、待关注

- 独立一轮 124 当前 429 限流重试：magpie 因 20 轮驱动重载，可能多次重试；若 ATTEMPTS=3 全 429 则 r124 本轮失败（如实标注，不虚假成功）。
- 双开实例与 20 轮驱动/独立一轮**并发调用** magpie group/group-2：模型层排队，属预期重载（用户「无上限 token」接受）。

## 五、限流实况（2026-12-28 晚确认）

- **账号级临时限制**：`[200109]`「检测到异常调用行为，当前账号已被临时限制使用，暂停 3 小时」，**Dec 29 00:33 UTC+8 解除**。
- 探测：`group/group-2` → **429**（限流）；`group/group` → **200（正常）**。
- **20 轮驱动（f770c01a）已跑完**（ALL 20 ROUNDS FINISHED），但：
  - 轮 121：有实际工作（63 rounds，reanchor-baseline 修至 324 行 + reanchor-root-resolution.test.ts 123 行 + 行数棘轮 0 越线），但**收口正文被限流**（final_text_chars=0，round121-rsi-round.md 451B 空记录）。
  - 轮 122 / 123：**全 429（0 rounds，未执行）**，记录 441B 空。
- **独立一轮 124（879078e5）**：**全 429（0 rounds，未执行）**，记录 445B 空，backlog_rem=0。
- **结论**：20 轮任务名义跑满，但轮 122/123 与独立一轮 124 均被限流未执行；轮 121 收口未拿到正文。需限流解除后重跑，或改用未限流的 group/group 通道。

## 六、待办（限流处理）

- 账号级限流到 Dec 29 00:33 UTC+8；期间 group/group-2 通道不可用。
- group/group（B 实例模型）通道 200 正常，可继续。
- 重跑候选：轮 122/123（20 轮收尾）+ 独立一轮 124（本轮）。

## 七、用户「不双开」（mid-turn）

- 用户决定**不双开**：A（8080）/B（8081）实例已终止（b444a853/8bc3d257 terminated），**8080/8081 端口已释放**。
- **收尾重跑（edf09d60，group/group）继续**：用 group/group（未限流）补齐未完成轮 122/123/124（用户已选「改用 group/group 立即继续」；「不双开」仅停双开实例，不停轮次）。
- 限流：group/group-2 通道受限（`[200109]`，Dec 29 00:33 解除）；group/group 通道可用（edf09d60 实跑证明）。

## 八、codelens-1号完成 + group/group-2 恢复 + 双开重启（轮 125）

- **codelens-1号（edf09d60 收尾重跑 122-124）完成**：轮 122（`d1cda83` R122-C1 MCP 配置路径纪律）+ 123（`f7310e1`/`dd2098c` R123-C1 行数棘轮闸红恢复）+ 124（`b209da5` R124-C1 闸脚本根解析尊重 `--root=`）；20 轮任务（104-123）+ 独立一轮（124）全部补齐。
- **group/group-2 恢复**：探测 HTTP 200 正常响应（限流已解除）。
- **双开重启**（用户「双开」）：A（8080 group/group-2，codelens.db，pid 109324，30 tools）+ B（8081 group/group，codelens-b.db，pid 100704，32 tools），v2.88.7 health ok。
- **双 codelens 自主 RSI 一轮（轮 125）**：驱动 `d6474e9d`（round_dual_one.py），model=group/group-2，**backlog 8 条**（round124 ⑦节：R124-C3 建议 / R124-C2 / R120-C3 / R84-C1 / R83-C5 / R98-C2 / R99-C2 / R100-C2），无上限 token，运行中；B 实例（group/group）在线红队。



