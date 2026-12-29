# 轮 73 执行单 · 活动营销 AI 流水线 MVP 原型（可运行 Demo）

> 赛题原文：「预期成果形式：**可运行原型或 Demo**、流程自动化工具」。
> 轮 72 只交了方案书 + 架构图，原型是空的。本轮把它做出来。
> 本执行单是本轮**唯一权威**；与方案书冲突时以本单为准。

---

## 0. 本轮性质

**实现轮，不是设计轮。** 判据只有一条：跑一条命令，磁盘上真的多出 7 类产物文件。
写多少文档、写多少注释都不算；**命令跑不通 = 本轮未完成**。

不做：接 HTTP 路由、改前端、接大模型、装新 npm 包（都不许）。

---

## 1. 最高优先级验收（先记死这一条）

在 `cwd=server` 执行：

```
node node_modules/tsx/dist/cli.mjs scripts/studio-demo.ts --input ../docs/review/studio-demo/input-brief.md --out ../docs/review/studio-demo/out
```

要求：**exit 0**，且 `docs/review/studio-demo/out/` 下出现这 8 个文件：

```
01-intake.json          需求解析结果
02-strategy.json        策略框架（3 个创意方向）
03-copy.json            文案包（4 模块）
04-visual-brief.json    视觉 brief（风格/色板/构图/尺寸）
05-visuals/cover.svg    主视觉示意稿
05-visuals/stage.svg    舞台示意稿
06-deck.html            6 页 16:9 幻灯片（可直接双击打开）
07-timing.json          各阶段实际耗时（毫秒）
```

**这条不通过，后面所有事都是空谈。** 先把这条打通，再谈质量。

---

## 2. 文件清单（8 个，每个 ≤300 行，总计 ≤1500 行）

| # | 文件 | 上限 | 职责 |
|---|---|---|---|
| 1 | `server/src/services/studio/studio.types.ts` | 120 | 全部契约类型，无逻辑 |
| 2 | `server/src/services/studio/studio.intake.ts` | 110 | 需求 md → Intake（字段抽取 + 缺失项识别） |
| 3 | `server/src/services/studio/studio.copy.ts` | 220 | Intake → Strategy（3 方向）+ CopyPack（4 模块） |
| 4 | `server/src/services/studio/studio.visual.ts` | 180 | Strategy+Copy → VisualBrief + 2 个 SVG 字符串 |
| 5 | `server/src/services/studio/studio.deck.ts` | 240 | 全部产物 → 6 页 DeckSlide + 内联 CSS 的 HTML |
| 6 | `server/src/services/studio/studio.pipeline.ts` | 140 | 编排 + 计时打点 + 落盘 |
| 7 | `server/scripts/studio-demo.ts` | 120 | CLI 入口：解析 `--input` / `--out`，调 pipeline |
| 8 | `server/tests/studio/studio.pipeline.test.ts` | 150 | happy path 全链 + 缺失字段降级 |

**不许新增第 9 个文件。** 需要更多逻辑就往这 8 个里塞（都在 300 行内）。

---

## 3. 契约（照抄，不许自创字段名）

```ts
export interface BriefField {
  key: string;
  label: string;
  value: string | null;
  missing: boolean;
}
export interface Intake {
  title: string;
  fields: BriefField[];
  missingKeys: string[];
}
export interface Direction {
  id: string;
  name: string;
  insight: string;
  tone: string[];
  risk: string;
}
export interface Strategy {
  directions: Direction[];
  selectedId: string;
}
export interface CopyModule {
  id: string;
  title: string;
  lines: string[];
}
export interface CopyPack {
  modules: CopyModule[];
  factNotes: string[];
}
export interface VisualBrief {
  style: string;
  palette: string[];
  composition: string[];
  sizes: Array<{ name: string; w: number; h: number }>;
}
export interface VisualAsset {
  name: string;
  svg: string;
  note: string;
}
export interface DeckSlide {
  kind: string;
  title: string;
  lines: string[];
  asset: string | null;
}
export interface StageTiming {
  stage: string;
  ms: number;
}
export interface StudioResult {
  intake: Intake;
  strategy: Strategy;
  copy: CopyPack;
  visualBrief: VisualBrief;
  visuals: VisualAsset[];
  slides: DeckSlide[];
  deckHtml: string;
  timing: StageTiming[];
  totalMs: number;
}
```

字段名一个都不许改 —— 测试与产物 JSON 都按这套读。

---

## 4. 确定性引擎规则（这是「不编造」的技术保证）

1. **零网络、零模型调用、零随机数**。同一份输入必须产出逐字节相同的 8 个文件（`07-timing.json` 的 ms 除外）。
2. 文案只能由**输入字段 + 固定模板**拼出。输入里没有的具体事实，一个字都不许加。
3. **禁用词黑名单**（**只扫两处**：① `CopyPack.modules[*]` 的 `title`+`lines`；② `deckHtml` 的**可见文本** —— 先删 `<style>`/`<script>` 整块与所有标签属性，只留标签之间的文字。**不扫** intake 原文回显、SVG、属性值 —— 否则 CSS 的 `width:100%` 和用户原话「不做销量类承诺」会被误判为违规）：
   `保证`、`一定`、`百分之百`、`销量`、`转化率`、`ROI`、`ROAS`、`排名第一`、`顶级`、`唯一`
4. **缺失字段**：文案对应位置插入 `（待企业提供）`，并在 `CopyPack.factNotes` 里逐条记 `字段 X 缺失：<原因>`。
5. **视觉**：SVG 只用 `<rect>` `<circle>` `<line>` `<polygon>` `<text>`。色板从固定 3 套里选一套。画面上必须有一行 `示意稿 · 非最终视觉`。**注释里不许出现连续两个连字符**（`--`），否则 XML 非法。
6. **幻灯片**：固定 6 页 —— 封面 / 洞察 / 文案 / 视觉 / 排期 / 收尾。1600×900 视口适配，纯内联 `<style>`，**无外部字体、无外链图片、无 `<script>`**。含 `@media print` 让 Ctrl+P 能存 PDF。

---

## 5. 输入样例（照抄落盘到 `docs/review/studio-demo/input-brief.md`）

```markdown
# 需求文档 · 新品发布体验会

- 客户：某消费电子品牌（演示占位，非真实客户）
- 活动类型：新品发布体验会
- 目标：让 300 位渠道伙伴与媒体了解新品三大卖点
- 预算档：中档
- 时间：2027 年 3 月
- 场地：城市会展中心 B1 展厅
- 禁忌：不使用红色作为主视觉色；不做销量类承诺
- 缺失项：品牌视觉资产、往届案例
```

`intake` 要能识别出 8 个字段，其中「缺失项」里的两项要进 `missingKeys`。

---

## 6. 门禁处置（按这个顺序，别乱）

### 6.1 先清既有 D4 债务（不是本轮引入，但会挡住验收）

```
node scripts/reanchor-baseline.mjs --check
```
当前实测：基线 801 / 现扫 813，**drift 9 + added 12**。这 21 处全部是 2026-12-26 18:20 已提交的测试文件与实现变化，不是本轮产物。确认后重锚：

```
node scripts/reanchor-baseline.mjs --apply --reason=轮73前置清理既有测试漂移与新增测试入基线
```

（`exec` 的 args 元素里不许有引号；上面这条无引号可直接用。）

### 6.2 写完代码后的四道闸

```
node node_modules/typescript/bin/tsc --noEmit          (cwd=server)
node node_modules/vitest/vitest.mjs run tests/studio   (cwd=server)
node scripts/check-file-size.mjs                       (cwd="")
node scripts/reanchor-baseline.mjs --apply --reason=轮73新增studio原型模块入基线
```

四道全绿才算本轮代码合格。

---

## 7. 事实红线（写进 README 与收口正文，5 条）

1. 不许声称「已接入大模型」。本轮是**确定性模板引擎**，零网络。
2. 不许声称「2 小时完成提案」。本原型是毫秒级，且**不代表真实模型生成耗时**；文案里不许出现「实测」「已实现」「已跑通」。
3. 视觉是 **SVG 示意稿**，不是效果图。
4. 客户是「演示占位，非真实客户」，不许改成任何真实企业名。
5. 赛题企业的 LOGO 与脱敏数据**一律未使用**。

---

## 8. 工具约束（踩过的坑，务必照做）

- `exec` 的 `command` 只能是 `node` 或 `git`；`args` 是数组，元素里**不许**出现 `;` `&` `|` `<` `>` `^` `$` `` ` `` `"` `\`。
- **不许 `node -e` 内联**（必被拒）。要跑逻辑先写文件，再 `exec node <路径>`。
- import 必须带 `.js` 后缀（`module: nodenext`）。
- `strict` + `noUncheckedIndexedAccess`：`arr[i]` 的类型是 `T | undefined`，取之前判空。
- 路径用正斜杠。`cwd` 只能是 `""` / `server` / `client`。
- 工具输出截断 12KB：别 print 整个 HTML。

---

## 9. 收口正文（8 段，缺一不可）

① **一条命令**（原样贴，含 cwd）② **8 个产物文件**（路径 + 字节数）③ **6 页幻灯片标题**（逐页列）④ **文案 4 模块标题 + 每模块首句** ⑤ **视觉 brief**（风格/色板/尺寸清单）⑥ **四道闸结果**（typecheck / vitest / 行数 / D4，各带 exit 码）⑦ **确定性证据**（连跑两次，8 个文件哈希是否一致）⑧ **红线自查**（5 条逐条回答「未违反」+ 证据）。

最后一句写「剩余风险」。

---

## 10. 止损与降级阶梯（按顺序执行，不许跳级）

| 触发 | 动作 |
|---|---|
| R55 时 `06-deck.html` 仍未落盘 | 砍掉 `studio.visual.ts` 的 SVG 生成，deck 里直接内联占位矩形 |
| R70 时 typecheck 未绿 | 砍掉 `studio.copy.ts` 的 3 方向逻辑，只留 1 方向，先保可运行 |
| R80 时一条命令仍跑不通 | **如实报告未达成**，把卡在哪一步写清楚，不许把没跑通说成跑通 |

**降级是允许的，虚报是不允许的。** 宁可交一个只出 3 个文件的版本，也不许在收口正文里写「已跑通」而实际 exit 非 0。
