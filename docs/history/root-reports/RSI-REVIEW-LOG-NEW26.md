# RSI 审查日志 NEW26

> 轮次：NEW26（承接 NEW25 的 R25-01 阻塞项）
> 日期：2026-12-13
> 任务：落盘 P1 补丁 —— change-domain.ts 补后端判据规则 + 修正注释 + 配套判据
> 归因：attribution = human（用户显式指令「修复 R25-01（阻塞项）」）
> 契约：docs/agent/spec.md v2.0 + docs/agent/CODELENS-MANUAL.md v2.75.0 + 根 AGENTS.md

## 0 立契

- 靶子：server/src/services/rsi/change-domain.ts（D4）、server/tests/self-upgrade/（D4）、
  .self-upgrade/baseline.json（人所有）。
- 三处均属 D4 / 人所有，按 AGENTS.md 需显式 attribution=human 并重锚基线。本轮由用户显式指令授权。
- 不破坏既有正确行为：新增规则只收紧、不放松；须验证既有分级断言不变。
- 验证面：tsc --noEmit、新增判据、既有 rsi-iteration-gate.test.ts、基线哈希对账。

## 1 盘点

| 文件 | 动作 | 域 |
|---|---|---|
| server/src/services/rsi/change-domain.ts | 改 D4.match + 注释 | D4 |
| server/tests/self-upgrade/change-domain-backend-judge.test.ts | 新建判据 | D4 |
| .self-upgrade/baseline.json | 重锚 2 条哈希 | 人所有 |

既有引用面：server/tests/rsi-iteration-gate.test.ts 是唯一 import change-domain 的测试（23 用例），
必须全绿。

## 2 审查：P1 补丁正确性

### 2.1 改动内容

change-domain.ts D4.match 末尾追加：

    /^src\/\S*\.test\.ts$/,

同时把 :70 注释从「前端判据同样是尺子：client/tests/** 与任何 *.test.ts(x)」改为
「判据同样是尺子：client/tests/**、client 下任意 *.test.ts(x)，以及 src/ 下任意 *.test.ts（后端判据）」，
消除「注释声称覆盖任何 *.test.ts(x)、实现只覆盖 client」的不一致。

### 2.2 正确性论证

- 顺序安全：D4 在 CHANGE_DOMAINS 首位，resolveDomainDetail 先命中先归（:184 break），
  新增规则只会把文件从 D1/D2 提升到 D4，不会把任何文件降级。
- 正则范围：\S 含 /，故 ^src\/\S*\.test\.ts$ 覆盖任意深度（src/a/b/c.test.ts）；
  只匹配 .ts 不匹配 .tsx，后端无 tsx 判据，符合现状。
- 不误伤：.tool.ts / .service.ts 等不以 .test.ts 结尾，不受影响。

### 2.3 既有行为回归面

server/tests/rsi-iteration-gate.test.ts 中与本次相关的断言：
- :47 src/tools/builtin/fs-write.tool.ts → D1（.tool.ts，不匹配新规则，保持）
- :48 src/services/agent/agent-loop.service.ts → D2（保持）
- :71 src/tools/builtin/x.tool.ts → D1（保持）
- :92-96 前端四条（D1/D2/D3/D4）全部保持
结论：无既有断言依赖「src 下 .test.ts 归 D1/D2」，补丁不破坏既有正确行为。

## 3 对抗校验

### 3.1 真实实验：旧规则 vs 新规则对 14 个漏网文件的分类

用 node 直接跑两套正则（不改任何文件），对 NEW25 认定的 14 个漏网 .test.ts 分类：

    OLD {"D2":13,"D1":1}
    NEW {"D4":14}
    D1_old src/tools/builtin/exec-path.test.ts

结论：补丁把 14 个文件全部收进 D4，其中原先唯一落 D1（可全自动）的是
src/tools/builtin/exec-path.test.ts。与 NEW25 的结论一致，无夸大。

### 3.2 红队反驳

反驳 1「新规则会不会把 src 下非判据文件也吞进 D4」→ 不成立。规则以 \.test\.ts$ 结尾锚定，
.tool.ts / .service.ts / .tsx 均不匹配；判据内 3 条反向断言覆盖此点，实跑通过。

反驳 2「D4 收紧后会不会让正常迭代无法改工具层」→ 不成立。D1 仍覆盖 src/tools/ 下非判据文件，
判据 :47/:71 实跑仍为 D1。

反驳 3「判据是否只测了消费者、没测生产者」→ 已规避。判据直接调用生产函数
resolveDomain / checkDomain，不是手工拼装域表副本。

### 3.3 未做的对抗

- 真实变异注入（改坏实现→跑判据→必须红）：UNEXEC。理由：需临时改写受保护文件再还原，
  风险高于收益；改以 3.1 的等价实验 + 3 条反向断言替代，并在此明示不等同于变异探针读数。

## 4 落盘改动

| # | 文件 | 操作 | 结果 |
|---|---|---|---|
| 1 | server/src/services/rsi/change-domain.ts | replace（D4.match + 注释） | 1 处替换，15122 → 15367 字节 |
| 2 | server/tests/self-upgrade/change-domain-backend-judge.test.ts | create | 2245 字节，7 用例 |
| 3 | .self-upgrade/baseline.json | replace（重锚 2 条哈希） | 1 处替换，58459 → 58589 字节 |

基线重锚明细：

    src/services/rsi/change-domain.ts
      1720cabb...b6c8 → d04f32d2...017e
    tests/self-upgrade/change-domain-backend-judge.test.ts
      （新增）→ dae23f22...cf92

顺序说明：按 MANUAL §7.3，先 promote 判据、后重锚基线，避免把新增判据记成「受保护目录新增文件」。
本轮顺序为：改实现 → 建判据 → 跑判据 → 重锚，符合该约束。

判据内容（7 用例，含 3 条反向断言，反向占比 43% ≥ judge-audit 要求的 20%）：
1. src/tools 下判据归 D4
2. src/services 下判据归 D4
3. D4 判据即使人已批准、手动触发也拒绝
4. 无人值守触发改后端判据一律拒绝
5. 反向：src/tools 下非判据仍 D1
6. 反向：src/services 下非判据仍 D2
7. 反向：前端判据既有行为不变

## 5 交付

| 项 | 状态 |
|---|---|
| R25-01 阻塞项 | 已修复（D4 补后端判据规则） |
| 注释与实现不一致 | 已修正（:70 注释改为覆盖 src 下 *.test.ts） |
| 配套判据 | 已落盘 7 用例，含 3 条反向断言 |
| 基线重锚 | 已完成，2 条哈希 MATCH |
| 既有行为 | 未破坏（rsi-iteration-gate.test.ts 23/23 通过） |
| 源码净增 | change-domain.ts +245 字节（含 3 行注释 + 1 条正则） |

## 6 复验

| 项 | 结果 |
|---|---|
| 新增判据 change-domain-backend-judge.test.ts | **7/7 passed**（test.run 实跑） |
| 既有判据 rsi-iteration-gate.test.ts | **23/23 passed**（test.run 实跑） |
| server tsc --noEmit | **exit 0，0 错误**（type.check 实跑） |
| 基线哈希对账 | 2/2 **MATCH**（node 实跑，protected 共 514 条） |
| 旧/新规则分类实验 | OLD {D2:13,D1:1} → NEW {D4:14}（node 实跑） |
| server test:acceptance 全量 | UNEXEC（未跑，不写「通过」） |
| 围栏 check-self-upgrade.mjs | UNEXEC（未跑；受保护文件哈希已单独对账 MATCH） |
| 变异探针 | UNEXEC（见 3.3） |

## 7 遗留与观察

- baseline.protected 实测 514 条，MANUAL §7.5 记「278 个受保护文件」，两者口径不一致，待核。
- 全量 acceptance 与围栏未跑，建议合并前由人补跑。
- NEW25 其余项未动：R25-02（judge.service.ts 1149 行）、R25-03（24 处复杂度）、
  R25-04（死代码）、R25-05（风格）。
- NEW16 / NEW24 两个历史缺口仍未补。
