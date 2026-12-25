# 一次性评审脚本归档（archive）

**为什么在这里**：这些脚本是历轮评审时**一次性**写的执行体（重锚 baseline / D4 复核 / 追加账本行），
执行完即失效——它们硬编码了当轮的行号、当轮的 baseline 快照、当轮的段落锚点，重跑必然错误。
留在 `docs/review/` 里会被后来者当成"可用的工具"，实际是**过期执行体**（R9 诊断 ⑦-3：一次性脚本混在文档目录里）。

**可复用的部分早已下沉**（不是搬移，是已有对应物）：

| 一次性脚本的用途 | 现在的常驻位置 |
|---|---|
| `_guardian4x-reanchor.mjs` → 重锚 protected 判据 | `scripts/reanchor-baseline.mjs`（`--apply` 写前备份 + 审计；`--check` 只读比对） |
| `_guardian4x-d4check.mjs` / `guardian-d4-r25.py` → D4 漂移复核 | `scripts/check-self-upgrade.mjs` + `tests/.../baseline-anchor*` 判据 |
| `guardian-r3x-append.mjs` / `_r36_apply_ledger.mjs` → 追加账本行 | 直接编辑 `docs/review/defects.jsonl` + `npm run check:defects`（D1–D9 九条断言） |

**归档纪律**：本目录只读留档，不进 `package.json`、不进 CI、不被任何脚本 import（`scripts/check-file-size.mjs`
扫 `scripts/` 与 `server`/`client`/`desktop` 源码根，不含本目录）。要复活其中任何逻辑，请改常驻脚本，不要直接跑这里的文件。

**文件清单（15 个，本轮 R9 ⑦-3 从 `docs/review/` 移入）**：`_guardian48-d4check.mjs`、`_guardian48-reanchor.mjs`、
`_guardian49-reanchor.mjs`、`_guardian50-reanchor.mjs`、`_guardian51-d4check.mjs`、`_guardian51-reanchor.mjs`、
`_guardian52-reanchor.mjs`、`_guardian53-reanchor.mjs`、`guardian-d4-r25.py`、`guardian-r33-append.mjs`、
`guardian-r34-append.mjs`、`guardian-r35-append.mjs`、`guardian-r36-append.mjs`、`guardian-r36-round-append.mjs`、
`_r36_apply_ledger.mjs`。
