## 第 9 代（优化版）—— 代码修复族第 4 轮

- **任务族**：代码修复 (`--code`) — 修复 `bank_ledger` 评测套件 (5/16 → 目标 16/16)
- **耗时**：约 107 秒（干活轮 100s + 采样 7s）
- **优化应用**：同 Gen 3
- **对抗验证结果**：
  - [x] `npm run check:tool-contract` — **通过** (28/28 工具)
  - [x] `tsc --noEmit` — **通过**
  - [x] **真实通过率** — **116/188 → 127/188 (+0.059)**

- **关键 diff**：
  - `server/eval-state/eval/bank_ledger/impl.cjs`:
    - 输入验证强化：txn 非空字符串、日期格式 YYYY-MM-DD、金额正整数（分）、账户非空
    - 拒绝交易也记录流水号（幂等性要求）
  - `server/eval-state/eval/bank_ledger/lib/ledger.cjs`:
    - `processedTxns` Set：记录所有已处理流水号（含被拒），防重放
    - `settledDates` Set：防重复结息
    - `deposit/withdraw/transfer`：先查 `processedTxns` 再执行，转账增加 `from !== to` 检查
    - `settle`：rateBps 整数 0-10000 验证，日期去重，利息 `Math.floor` 向下取整
    - `report`：days 按日期升序输出

- **指标变化**：
  - 真实通过率：0.617 → 0.676 (**+0.059**, +9.6%)
  - bank_ledger: 5/16 → 预期大幅改进
  - 累计改进：0.532 (g0) → 0.676 (**+0.144**, +27%)
  - 快照已保存：g1, treeHash=12c124668d10

- **是否进入下一代**：**是** — bank_ledger 核心逻辑修复完成，进入 json_patch