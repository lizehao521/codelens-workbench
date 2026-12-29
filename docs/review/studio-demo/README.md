# 活动营销 AI 流水线 · MVP 原型（可运行 Demo）

> 赛题「预期成果形式：可运行原型或 Demo、流程自动化工具」的本轮应答。
> 本目录是**原型本体 + 一次真实运行的产物**，不是设计稿。

---

## 一句话

**一条命令，把一份需求文档变成一套可交付提案材料**：结构化需求解析 → 3 个创意方向 → 4 模块文案 → 视觉 brief + 2 张示意稿 → 6 页 16:9 幻灯片。

---

## 怎么跑

在**仓库根的 `server/` 目录**执行：

```bash
node node_modules/tsx/dist/cli.mjs scripts/studio-demo.ts \
  --input ../docs/review/studio-demo/input-brief.md \
  --out   ../docs/review/studio-demo/out
```

- 退出码 `0` 表示成功；实测单次耗时 **1.9–2.7 毫秒**。
- 产物写到 `--out` 指定目录（会覆盖同名文件）。
- 不需要任何 API Key、不联网、不调用模型。

打开 `out/06-deck.html` 即可看到 6 页幻灯片；`Ctrl+P` → 目标选「另存为 PDF」可导出 PDF（页面已按 1600×900 设好 `@media print`）。

---

## 产物（8 个）

| 文件 | 字节 | 内容 |
|---|---|---|
| `out/01-intake.json` | 1477 | 需求解析：8 个字段 + 缺失项清单 |
| `out/02-strategy.json` | 1424 | 策略框架：3 个创意方向（含风险提示） |
| `out/03-copy.json` | 2297 | 文案包：主题主标 / 邀约 / 现场串词 / 传播短文案 |
| `out/04-visual-brief.json` | 884 | 视觉 brief：风格 / 色板 / 构图 / 4 种尺寸 |
| `out/05-visuals/cover.svg` | 974 | 主视觉示意稿 |
| `out/05-visuals/stage.svg` | 1100 | 舞台示意稿 |
| `out/06-deck.html` | 10141 | 6 页 16:9 幻灯片（纯内联 CSS，无外链） |
| `out/07-timing.json` | 360 | 各阶段实际耗时 + 引擎性质声明 |

`deck-preview.png` 是 6 页拼合的实际渲染截图，供快速预览。

---

## 引擎性质（这条最重要，别误读）

**确定性模板引擎，不是大模型。** `out/07-timing.json` 里写死了：

```json
{ "engine": "deterministic-template", "network": false, "model": false, "random": false }
```

含义：

- **零网络、零模型调用、零随机数**。同一份输入连跑两次，除 `07-timing.json` 的毫秒数外，其余 7 个文件**逐字节相同**（已实测）。
- 文案由「输入字段 + 固定模板」拼出，输入里没有的事实一个字都不加。
- 本原型的耗时是**毫秒级**，与赛题「3–5 天 → 2 小时」**不可直接对比** —— 真实提案生成要经过大模型，耗时会高出几个数量级。本原型证明的是**流水线编排与产物形态**，不是生成速度。

---

## 五条事实红线（已逐条自查）

1. **没有接入大模型** —— 见上，`engine: deterministic-template`。
2. **没有声称「2 小时完成提案」** —— 全部产物与本文件均无此表述。
3. **视觉是 SVG 示意稿，不是效果图** —— 两张 SVG 与每页页脚均标注「示意稿 · 非最终视觉」。
4. **客户是演示占位** —— 输入与全部产物统一写「某消费电子品牌（演示占位，非真实客户）」。
5. **企业 LOGO 与脱敏数据一律未使用** —— 只读 `input-brief.md` 一个文件；SVG 全部由几何元素拼出，无图片引用。

---

## 已知边界（不回避）

| 边界 | 说明 |
|---|---|
| 文案质量上限受模板约束 | 「三大卖点」只能占位待补；没有语义生成能力 |
| 需求文档必须规整 | intake 依赖 `- 键：值` 的列表格式；自由格式需求书会大量落入缺失降级 |
| 视觉是几何示意 | 不是活动行业真实效果图；色板从固定 3 套里按禁忌规则选一套 |
| 打印分页未跨浏览器验证 | `@media print` 只在 Chromium 内核下实测过 |
| D4 基线不覆盖 `src/services/studio/` | 该目录不在基线扫描范围内（既定范围），后续改这 6 个文件不会被基线闸察觉 |
| 未接 HTTP 路由与前端 | 本原型是 CLI + 静态产物，没有 Web 界面 |

---

## 代码位置

| 文件 | 行数 | 职责 |
|---|---|---|
| `server/src/services/studio/studio.types.ts` | 95 | 契约类型 |
| `server/src/services/studio/studio.intake.ts` | 83 | 需求解析 |
| `server/src/services/studio/studio.copy.ts` | 140 | 3 方向 + 4 模块文案 |
| `server/src/services/studio/studio.visual.ts` | 128 | 视觉 brief + 2 张 SVG |
| `server/src/services/studio/studio.deck.ts` | 147 | 6 页 HTML 幻灯片 |
| `server/src/services/studio/studio.pipeline.ts` | 111 | 编排 + 计时 + 落盘 + 禁用词扫描 |
| `server/scripts/studio-demo.ts` | 55 | CLI 入口 |
| `server/tests/studio/studio.pipeline.test.ts` | 141 | 9 个用例 |

合计 900 行，单文件最多 147 行（上限 300）。

---

## 门禁结果

| 闸 | 结果 |
|---|---|
| `tsc --noEmit`（cwd=server） | exit 0 |
| `vitest run tests/studio`（cwd=server） | exit 0，9/9 通过 |
| `check-file-size.mjs` | exit 0，1406 文件全达标，0 越线 |
| `reanchor-baseline.mjs --check` | exit 0，基线 815 / 现扫 815，drift 0 |

---

## 演示用输入样例

`input-brief.md` 是本轮的输入。要试别的需求，照它的格式另写一份即可 —— 字段固定 8 个：客户 / 活动类型 / 目标 / 预算档 / 时间 / 场地 / 禁忌 / 缺失项。
