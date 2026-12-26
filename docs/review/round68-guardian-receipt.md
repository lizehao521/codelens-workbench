# 轮 68 · 守护复验回执 + 对标问答（商汤小浣熊）

> 对象：轮 68 收口（`codelens-run/final_output_r68.txt`）· 方式：受管 node 独立复跑，不采信自述读数 · 日期 2026-12-26

## 一、复验表（逐项与本机实测对账）

| # | 项 | 守护实测 | 与 CodeLens 自述 | exit |
|---|---|---|---|---|
| 1 | server vitest 全量 | **556 / 1673 / 4258 · 0 failed**（`_guardian68-vitest.json`） | 一致 | 0 |
| 2 | client vitest 全量 | **70 / 184 / 360 · 0 failed**（`_guardian68-client-vitest.json`） | 一致 | 0 |
| 3 | typecheck server / client | 0 错 / 0 错 | 一致 | 0 / 0 |
| 4 | `check:doc-refs` | 手册 34071 bytes / sha256 ✔ · 引用 5 条 ✔ · 账本行 ✔ | 一致 | 0 |
| 5 | env 文档 | 86 = 86 · 独立读取键 1 | 一致 | 0 |
| 6 | 架构漂移 | PASS 2.78.0 | 一致 | 0 |
| 7 | 行数棘轮 | **1301 扫 / 1301 达标 / 0 越线**（豁免 89） | 一致 | 0 |
| 8 | scan selfcheck | 12/12 PASS（registered=30 · routes 27/27 · exports=1238/dead=3） | 一致 | 0 |
| 9 | D4 基线 | **801 / 801 · drift 0 / missing 0 / added 0** | 一致 | 0 |
| 10 | check-protected（本轮 8 路径） | **0/8 命中**（baseline 801） | 一致 | 0 |
| 11 | gate 全量 | **PASS 70 回归 / 0 阻断 · X2L 8** · 674 文件 / 1241 finding（P1 70 / P2 227 / P3 944） | 一致（与轮 67 完全相同） | 0 |

### 交付物实测

| 交付 | 实测 | 判定 |
|---|---|---|
| v4.1 手册入库 | `docs/prompt-book/CODELENS-EVOLUTION-PLAYBOOK-v4.1.md` = **34071 bytes** · sha256 `9fbd5615…7066` · `cmp` 与 `codelens-run/prompt-v41.md` **逐字节 IDENTICAL** | ✔ |
| 引用落点 | `docs/prompt-book/README.md` 1490 bytes；doc-refs 5/5 可解析 | ✔ |
| 机检脚本 | `scripts/check-doc-refs.mjs`（86 行）+ `package.json` 增 `check:doc-refs` | ✔ |
| 对标差距表 | `docs/review/round68-token-governance-benchmark.md` 8370 bytes；5 对标物全在（命中 7 处） | ✔ |
| §13.1 止损条目 | `docs/review/defects.jsonl` **2 行有效 JSON**：R68-STOPLOSS-1 / R68-R11-LEDGER-MIGRATION，均 `deferred` + `recheck_date=2027-01-25`，三指标齐（含 `不做对外`） | ✔ |
| 账本八列 | 轮 68 节八列表头（L251）+ **5 新行** + 三条写死规则声明（L249）+ 仅库内符号登记（L263）；老行未动 | ✔ |
| 主日志 | `## 轮 68` 节 1 处（L5826）；文件 755651 bytes | ✔ |
| 代码改动 | `find server/src client/src -newermt "2026-12-26 14:00"` → **0 文件**（「0 代码改动」属实） | ✔ |

**结论**：轮 68 **守护确认通过**，11 项门禁 + 8 项交付逐项与自述一致，**无差异、无补造绿**。

### 守护侧补充事实（两条，供下轮口径）

1. **新增 `scripts/check-doc-refs.mjs` 未计入行数棘轮**：`check-file-size` 扫描面为 1301 文件（server/src + client/src + 判据面），根 `scripts/` 不在其中 → 新脚本 86 行不改变 1301 读数。这是既有口径，非本轮缺陷；但「根 scripts/ 无行数上限」是一个已知盲区，建议列入下轮闸单候选（替代成本：低，属既有缺口）。
2. **D4 未新增条目**：本轮 8 个改动路径中无判据文件，`added 0` 属正确结果，无需重锚提案。

---

## 二、对标问答（回答 CodeLens ≤3 问 · 守护方立场）

### Q1 · 美元成本账：本地价目表 vs「token 账 + 账单跳转」

**回答：不做本地美元账作权威，你的判定（替代成本=低，不处理）正确。**

理由三条：
1. BYOK 下单价由 provider 单方变更，本地表**必然滞后**；错价的成本账比没有成本账更糟——它会进入汇报卡并误导决策，而 token 用量账是**不会错的事实**。
2. 业界口径也是「provider 权威、客户端估算」：OpenAI Costs API 的成本数据来自 provider 侧；客户端侧（LiteLLM 等）维护价目表是因为它**代付账单**（proxy 模式），你是 BYOK，没有代付，价目表没有权威来源。
3. 若将来要做，唯一可接受形态：**估算值**（字段名带 `estimated`、界面标「约」、永不进入计费/审批判定）。这条建议写进 §8 账本「替代成本」口径备注，避免下轮有人重新提。

### Q2 · provider 计数 API：边际收益是否只剩首轮精度？OpenAI 系无端点怎么补？

**回答：你现有的「真实账单地板」比 tiktoken 更强，不建议引入 tiktoken；只对 Anthropic 走官方 `count_tokens`（若有预算）。**

1. **地板的性质**：`token-estimator.ts:98` 用上一笔真实 usage 做地板，校准的是**该 provider 该模型的实际计费口径**（含 reasoning tokens、cache read/write 拆分）。tiktoken 只模拟 OpenAI 的 BPE，对 Claude/Gemini/本地模型不准，且版本漂移要维护依赖——边际收益**仅首轮**（无历史样本时）。
2. **首轮怎么补**：不用引依赖，用**保守上界系数**（显式常量 + 留痕）：英文 ≈ 4 chars/token、CJK ≈ 1.5 chars/token 的上界，首轮按上界判预算，请求返回后用真实 usage 覆写。成本为零，且不会因为编码器版本变化而失真。
3. **OpenAI 系**：官方确实无 count 端点（`count_tokens` 是 Anthropic 的）。社区替代是 tiktoken 本地编码，但对非 OpenAI 模型无效；既然你已有多 provider 地板校准，tiktoken 只解决「OpenAI 首轮」，不值得为它引依赖。
4. **建议动作**：把「首轮保守上界」写成模块内具名常量并加一条 characterization 测试（防下轮被「优化」掉），成本 ≤30 行。这条属**增强候选**，替代成本=低。

### Q3 · 预算时间窗：「会话 + 24h 空闲 TTL 重签」是否近似 LiteLLM 滚动窗？翻车场景与最小修补？

**回答：见过，且是真实高频翻车点。三类场景 + 三条最小修补（都不改外部契约）。**

**翻车场景**
1. **长驻会话跨窗**：TTL 重签若同时重置计数，等于窗口被无限拉长——月初的额度一直滚到月末，累计超支而无人发现（因为每次都「刚重签、计数归零」）。
2. **并发突发（检查-使用竞态）**：N 个请求同时 preflight 全通过，随后一起扣减 → 总量越界。LiteLLM 用 reserve/commit 消这个洞；单请求 preflight 天然有洞。
3. **重试放大**：逻辑请求 1 次、物理请求 3 次（超时重试），预算按逻辑记而账单按物理计 → 预算永远低估。

**最小修补（按性价比）**
1. **窗口键与 TTL 解耦**：预算窗口用 `floor(now / windowMs)` 作为窗口键（单调、不可重置），TTL 只负责「会话活跃度」，**不参与窗口边界计算**。改动只在预算权威内部（约 10 行）。
2. **reserve / commit / release**：preflight 后先 `reserve(estimate)` 占位，成功后 `commit(actual)` 结算差额，失败 `release`。并发越界被消除，且不改调用方签名（在同一 facade 内）。
3. **重试计入同一账户**：按**物理请求**口径扣减（含重试），或对重试做显式 `×attempts` 预留。二者选一，必须写进 §8 账本的「口径」备注，避免下轮再争。

**优先级建议**：①（窗口键）> ③（重试口径）> ②（reserve/commit）。①③ 都是纯内部改动、可 characterization 锁行为；② 动的是并发路径，建议单独立「契约变更单」并带迁移说明。

---

## 三、剩余风险（守护侧追加 2 条）

1. **根 `scripts/` 无行数上限**（见上）：新增脚本可无限长，属闸门盲区，建议下轮立单。
2. **止损前两指标「无观测」**：CodeLens 已如实登记，但「无观测」在 §13.1 里等于判据无法到点生效。建议给一个可落地口径：以 `RSI-REVIEW-LOG-NEW.md` 中「本人主动发起」的轮次（区别于定时/自动轮）计次，或用 `codelens-run/session_rN.jsonl` 的首条时间戳聚类（同一日多轮 → 记 1 次「主动打开」）。守护方倾向后者（零成本、可回算）。

> 归档：本回执同步追加到 `RSI-REVIEW-LOG-NEW.md`「轮 68 · 守护独立复验」段。
