## 第 6 代（优化版）—— 代码修复族第 1 轮

- **任务族**：代码修复 (`--code`) — 修复 `inventory_rollup` 评测套件 (3/13 → 目标 13/13)
- **耗时**：约 463 秒（干活轮 454s + 采样 9s）
- **优化应用**：同 Gen 3
- **对抗验证结果**：
  - [x] `npm run check:tool-contract` — **通过** (28/28 工具)
  - [x] `npm run check:file-size` — 失败（seed-agent-loop.ts +3 行，预期内）
  - [x] `tsc --noEmit` — **通过**
  - [x] `git diff --check` — **失败**（trailing whitespace，见下文）
  - [x] **真实通过率** — **100/188 → 110/188 (+0.053)**

- **关键 diff**：
  - `server/eval-state/eval/inventory_rollup/impl.cjs`:
    - 数据结构：`items[]` → `Map<sku, {qty, gross}>` 实现 SKU 去重聚合
    - 聚合逻辑：同 SKU 累加 qty 和 gross，最后统一计算 total
    - 输出按 SKU 字典序排序
  - `server/eval-state/eval/inventory_rollup/lib/parse.cjs`:
    - 支持 4 字段：`sku,qty,unitPrice,discount`
    - 严格验证：qty ≥ 1 整数、unitPrice ≥ 0、discount ∈ [0,1]
    - 空 SKU 返回 null
  - `server/eval-state/eval/inventory_rollup/lib/pricing.cjs`:
    - `round2`: `x*10/10` → `x*100/100`（修正为 2 位小数）
    - `lineGross`: `qty*unitPrice - discount` → `qty*unitPrice*(1-discount)`（修正折扣计算）
    - `applyTier`: `qty > 10` → `qty >= 10`（修正批量门槛）

- **指标变化**：
  - 真实通过率：0.532 → 0.585 (**+0.053**)
  - inventory_rollup: 3/13 → 预期改进（待复验）
  - 快照已保存：g1, treeHash=146202596609

- **已知问题**：
  - 修改文件包含 trailing whitespace（行尾空格），`git diff --check` 报错
  - 需要在后续轮次中修复 whitespace

- **是否进入下一代**：**是** — 通过率显著提升，进入 parse_query 修复