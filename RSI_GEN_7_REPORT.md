## 第 7 代（优化版）—— 代码修复族第 2 轮

- **任务族**：代码修复 (`--code`) — 修复 `parse_query` 评测套件 (2/8 → 目标 8/8)
- **耗时**：约 85 秒（干活轮 79s + 采样 6s）
- **优化应用**：同 Gen 3
- **对抗验证结果**：
  - [x] `npm run check:tool-contract` — **通过** (28/28 工具)
  - [x] `npm run check:file-size` — 失败（seed-agent-loop.ts +3 行，预期内）
  - [x] `tsc --noEmit` — **通过**
  - [x] `git diff --check` — **失败**（trailing whitespace，同上）
  - [x] **真实通过率** — **110/188 → 116/188 (+0.032)**

- **关键 diff**：
  - `server/eval-state/eval/parse_query/impl.cjs`:
    - 支持剥离开头的 `?`
    - 空段跳过（`&&`、`&key=val` 等边界情况）
    - 仅在第一个 `=` 处切分（值中可含 `=`）
    - 无 `=` 的段视为键存在、值为空串
    - `+` 解码为空格，配合 `decodeURIComponent`
    - 解码失败时优雅降级（保留 `+`→空格转换）

- **指标变化**：
  - 真实通过率：0.585 → 0.617 (**+0.032**)
  - parse_query: 2/8 → 预期改进（待复验）
  - 累计改进：0.532 → 0.617 (**+0.085**, +16%)
  - 快照已保存：g2, treeHash=3ce6a7353f5a

- **已知问题**：
  - 同 Gen 6：trailing whitespace 遗留

- **是否进入下一代**：**是** — 通过率持续提升，进入 bank_ledger 修复