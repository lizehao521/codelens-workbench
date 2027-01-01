/**
 * task-self-upgrade.ts — 向 Agent 下达一次「改自己源码」的任务。
 *
 * 与 seed-agent-loop 的区别：
 *   - 那些轮次改的是 `workspace/eval/<id>/impl.cjs`（题目沙箱里的实现），分数是做题分数；
 *   - 这一轮改的是产品源码本身，判据在 `tests/self-upgrade/` 下，
 *     由 `scripts/check-self-upgrade.mjs` 机械验证，Agent 改不动判据（改了就作废）。
 *
 * 靶子轮换（`--task=` 选择）：
 *   1) `src/utils/ssrf-guard.ts` —— IPv6 形态漏判（已落地，2.1.0）
 *   2) `src/services/tools/observation-render.ts` —— 工具结果回灌截断（已落地，2.2.0）
 *   3) `code-check` —— 缺「自检手段」：它改完无法编译/试跑（本题）
 *   4) `fs-replace` —— 缺「改动粒度」：只能整份覆盖，长文件必然带字面量噪声
 *
 * 为什么把源码原文放进任务书，而不是让它自己 fs.read：
 * 实测（session 40e4cf69）它 14 轮全花在读同一个文件上——工具返回的是全文，
 * 但回灌给模型时被截断，模型只能按 lineStart/lineEnd 反复切片重读，最后耗尽迭代预算，
 * 一次写入都没发生。把内容直接放进 prompt 是绕开这个已知截断，不是替它思考：
 * 判断和改写仍然全部由它完成。（这个缺陷本身，就是本轮要它修的东西。）
 *
 * 前置：服务必须以 SANDBOX_ROOT=<server 目录> 启动，否则 fs.* 工具够不到 src/。
 *
 * 用法：npx tsx scripts/task-self-upgrade.ts --task=code-check
 */

import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { buildDispatchTail } from './lib/sse-tail.mjs'; import { getNextKey } from './lib/api-key-pool.js';
import { buildTask, buildCodeCheckTask, buildCodeCheckFixTask } from './lib/task-builders-codecheck.js';
import { buildCodeCheckColumnTask, buildFsReplaceTask, buildFsReplaceFixTask, buildTestRunScaffoldTask } from './lib/task-builders-fs.js';

// 凭证与上游地址只从 .env / 进程环境读，源码里不写（与 env.ts 同一口径）。
const envPath = path.join(process.cwd(), '.env');
if (existsSync(envPath)) process.loadEnvFile(envPath);

const BASE = process.env.UPGRADE_BASE ?? 'http://127.0.0.1:8080';
const TARGET = 'src/services/tools/observation-render.ts';

/** 本轮题目：`--task=code-check`（缺自检手段）或 `obs-render`（上一轮那题）。 */
const TASK_ID = (process.argv.find((a) => a.startsWith('--task=')) ?? '--task=code-check').slice('--task='.length);

/**
 * 每题的文件清单与判据 —— 从 `self-upgrade/tasks.json` 读，不在这里再写一份。
 *
 * 为什么改成外部文件：自动化循环要按同一份规格打基线、派单、验证。
 * 若规格在脚本里硬编码、循环另抄一份，两边一旦漂移，就会出现「围栏守的是上一道题」
 * 这种最难查的错——它不报错，只是把一次越界当成合法升级放过去。
 */
interface TaskSpec {
  id: string;
  title?: string;
  allowed: string[];
  judge: string;
  maxAttempts?: number;
}

const TASKS: Record<string, { allowed: string[]; judge: string }> = (() => {
  const file = path.join(process.cwd(), 'self-upgrade', 'tasks.json');
  if (!existsSync(file)) {
    console.error(`FATAL: 找不到题目规格 ${file}`);
    process.exit(1);
  }
  const raw = JSON.parse(readFileSync(file, 'utf8')) as { tasks?: TaskSpec[] };
  const map: Record<string, { allowed: string[]; judge: string }> = {};
  for (const t of raw.tasks ?? []) {
    // 历史轮次的书写补丁（`*-fix`）与主番茄共用同一份规格：
    // 它其实是同一个靶子的第二/第三次尝试，不是新题。
    map[t.id] = { allowed: t.allowed, judge: t.judge };
  }
  // 兼容旧调用名：上一轮的 `*-fix` 单派习惯先保留，避免脚本突然找不到题。
  for (const suffix of ['-fix']) {
    for (const t of raw.tasks ?? []) {
      const alias = `${t.id}${suffix}`;
      if (!map[alias]) map[alias] = { allowed: t.allowed, judge: t.judge };
    }
  }
  return map;
})();

interface StreamResult {
  sse: string;
  durMs: number;
}

/** 无头运行必须自己开写入授权，否则 fs.write 会停在等审批。 */
function request(method: string, p: string, body?: unknown): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = new URL(p, BASE);
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method,
        headers: data
          ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }
          : {},
      },
      (res) => {
        let buf = '';
        res.on('data', (d) => (buf += d.toString()));
        res.on('end', () => resolve(buf));
      },
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function enableHeadlessWrites(): Promise<void> {
  try {
    const cfg = JSON.parse(await request('GET', '/api/v1/sandbox-permissions'));
    await request('PUT', '/api/v1/sandbox-permissions', {
      allowDirs: cfg.allowDirs ?? [],
      autoApprove: { ...(cfg.autoApprove ?? {}), fsDestructive: true },
    });
    console.log('🔓 已开启无头写入（autoApprove.fsDestructive=true）');
  } catch (e) {
    console.warn(`⚠ 开启无头写入失败（继续）: ${e instanceof Error ? e.message : e}`);
  }
}


/**
 * 前端题：把迭代闸门的展示逻辑从组件里抽成可测的纯函数。
 *
 * 为什么值得做：后端已经把「未执行」当成三态之一，但**界面上怎么画**没人守。
 * 把 unexec 渲染成绿色 = 在界面把「没跑」说成「通过」——用户看的恰恰是界面。
 * 内联在组件里的逻辑没法被这样检验，所以第一步是把它抽出来。
 */
function buildIterationViewTask(): string {
  return `给**你自己**的前端抽一份展示逻辑：把迭代闸门里内联的筛选与三态映射，抽成可测的纯函数模块。

你的第一个动作就是这次调用，前面不要任何说明文字：
  fs.write { operation: "create", path: "src/lib/iteration-gate-view.ts", content: "…完整实现…" }

──── 只改这两个文件 ────
新建 src/lib/iteration-gate-view.ts
改   src/components/agent/RsiIterationGate.tsx（把内联的筛选与映射换成从上面 import）

**只准改这两个**。不要动 hooks/ lib 里的其它文件、不要动 App.tsx、不要动任何 .test.ts。

──── 新模块要导出什么（字段名必须完全一致）────
type FilterMode = 'all' | 'attention' | 'ok';
type DecisionLike = string;
type ItemLike = { id: string; task: string; decision: string };

function filterIterations(items: ItemLike[], filter: FilterMode): ItemLike[]
function decisionTone(decision: DecisionLike): 'success' | 'danger' | 'warning' | 'muted'
function statusLabel(status: 'pass' | 'fail' | 'unexec'): string
function statusClass(status: 'pass' | 'fail' | 'unexec'): string

**必须是纯函数**：不 import React、不碰 window、不读全局。参数进、值出。

──── 行为（逐条，判据就是按它写的）────
1) filterIterations：'all' 返回原样；'attention' 只留 decision 为 rollback/escalate/halt 的；
   'ok' 只留 decision 为 continue 的。空数组进来出空数组，不许抛异常。
2) statusLabel：pass → 通过；fail → 未通过；**unexec → 未执行**（绝不能是「通过」或「成功」）。
3) statusClass：用项目既有的语义类（text-success / text-danger / text-warning / text-text-tertiary）。
   **unexec 绝不能含 success**；pass 与 fail 必须不同色，且 pass 不含 danger。
4) decisionTone：continue → success；rollback / halt → danger；retry / escalate → warning；
   未知值 → muted（**不要抛异常**）。

──── 组件那边怎么改 ────
把 RsiIterationGate.tsx 里那段筛选 items 的 if，以及 TONE_CLASS / DECISION_TONE / DECISION_LABEL /
STATUS_CLASS / STATUS_LABEL 这几处映射，改成从新模块 import。**页面渲染结果不能变。**

──── 自查 ────
用 code.check 查这两个文件语法；然后用 fs.read 只看新模块的导出名，确认四个函数名一个没写错。
写完只回一句「已抽出展示逻辑并接回组件」。`;
}

function buildTestRunTask(): string {
  const example = readFileSync(path.join(process.cwd(), 'src/tools/builtin/code-check.tool.ts'), 'utf8');
  const registryRaw = readFileSync(path.join(process.cwd(), 'src/tools/builtin/index.ts'), 'utf8');
  /**
   * 任务书必须与现场一致 —— 这是被一次真实的 29k 字符自我辩论换来的教训：
   * 上一轮已经注册过 testRunTool，而任务书里「index.ts 当前全文」也是实时读的、
   * 已经含那两行，于是它发现「你让我加，但全文里已经有了」，从这一步开始推演
   * 「任务书是不是错了」，一路推理到 max_tokens 写满，零工具调用。
   *
   * 所以：展示给它的全文永远剥离 testRunTool（呈现「注册前」的样子），
   * 第 2 步的文案按现场是否已注册切换。
   */
  const alreadyRegistered = /\btestRunTool\b/.test(registryRaw);
  const regLines = registryRaw.split('\n');
  const arrStart = regLines.findIndex((l) => l.includes('BUILTIN_TOOLS'));
  const arrSnippet = regLines
    .slice(arrStart >= 0 ? arrStart : 0)
    .filter((l) => !l.includes('testRunTool'))
    .join('\n');
  const step2 = alreadyRegistered
    ? `2) index.ts 已经注册过 testRunTool（上一轮你改好了），这一轮不要动它。`
    : `2) 给 src/tools/builtin/index.ts 用 **replace** 改两处（不要 overwrite 重抄）：
   ① oldText:  import { codeCheckTool } from './code-check.tool.js';
      newText:  这一行 + 换行 + import { testRunTool } from './test-run.tool.js';
   ② oldText:    codeCheckTool,\\n];
      newText:     codeCheckTool,\\n  testRunTool,\\n];
   两处都要改：只改数组 → Cannot find name 'testRunTool'；只改 import → 工具不生效。`;
  return `你正在执行一次「自我升级」：给**你自己**加一个跑测试的入口 test.run。

你的第一个动作就是这次调用，前面不要写任何说明文字：
  fs.write { operation: "create", path: "src/tools/builtin/test-run.tool.ts", content: "…完整实现…" }
一次写完整份（约 150~200 行），然后自查，然后改注册表。
（实测教训：有一轮你写了 29000 字符的「计划」才准备动手，8k 的输出上限在计划阶段
就用完了，一个字节都没落盘。不要计划，直接写；不确定的细节按下面规格先落下来。）

为什么需要它：你现在有 fs.write / replace / code.check，但都验不了**行为**。
给 fs.write 加 replace 那轮，8 条判据过了 7 条，红的正是行为（CRLF 被写混）——
语法合法、类型自洽、code.check 也绿，你却没有任何手段发现它。

要造的东西：跑**指定的一个**测试文件，读回「过了几条、挂了几条、挂在哪、为什么」。
不跑全量——全量几十秒，你会因此不敢用。

──── 真实契约（照它写，不要自己造字段名）────
范例工具（src/tools/builtin/code-check.tool.ts 全文；注意 handler 签名、返回形状、错误对象结构）：

──── 范例开始 ────
${example}
──── 范例结束 ────

元数据（字段名完全一致）：
  name:'test.run' / wireName:'test_run' / displayName:'跑测试'
  category:'compute' / risk:'medium' / approvalMode:'none'
  timeoutMs:120000 / maxResultChars:4000 / idempotent:false / source:'builtin'
  enabled:() => true / handler: async (args, ctx): Promise<ToolOutcome> => {...}
  导出名必须是 testRunTool。

inputSchema 两个字段（required 只有 ['file']）：
  file:      { type:'string', description:'沙箱相对路径，tests/ 下且 .test.ts 结尾', maxLength:512 }
  timeoutMs: { type:'number', description:'超时毫秒，默认 60000，范围 1000..120000' }

error.kind 是 LOCKED 的 10 值 union，写错编译不过，不要自造：
  invalid_args · not_found · security · timeout · rate_limit · network · upstream · mcp · circuit_open · internal
本题只用四个：越界 → security；格式不符 / 用例跑挂 → invalid_args；不存在 → not_found；
超时 → timeout；读不到报告（自身故障）→ internal。

──── 怎么跑（API 真值，不是建议）────
- 入口：<ctx.sandboxRoot>/node_modules/vitest/vitest.mjs
- 用 process.execPath 跑它，参数：['run', file, '--reporter=json', '--outputFile=<临时文件>']
  ⚠ 这个入口必须真的放进参数数组。你已经连续两轮写了 const vitestEntry = ... 却没传进去，
    结果是 node 把 'run' 当脚本名，永远拿不到报告。
- 禁用 shell:true（C9 会传 'tests/x.test.ts && calc' 这种名字）。
- cwd 用 ctx.sandboxRoot。
- 从 JSON 读 testResults[].assertionResults[]：title / fullName / status / failureMessages。
- failureMessages[0] 是整段堆栈，**只取断言那一句**（含 'AssertionError' 或 'Error:' 的行），
  长度 <400，不含 'node_modules' 与堆栈箭头行（C3 会量）。

──── 行为（判据 C1–C10，只锁可观察结果）────
C1 全绿 → ok:true，total/passed/failed 三个数都对；只跑指定文件（夹具正好 4 条，
   跑到 1000+ 说明你跑了全量）。
C2 有失败 → ok:false，code='TEST_FAILED'，passed/failed 准确，failures 每条含
   name（能指到 'probe B'）与 message（含断言原文）。
C3 failures 条数 == failed；message 不含 'node_modules'、不含堆栈箭头、<400 字符。
C4 只允许 tests/ 下的 *.test.ts：src/app.ts / package.json / *.test.ts.bak
   → code='UNSUPPORTED_TARGET'，kind='invalid_args'。
C5 'tests/../package.json' / '../../etc/passwd' / 'C:/Windows/win.ini' / '/etc/passwd'
   → ok:false 且 **kind='security'**（不是 UNSUPPORTED_TARGET，判据分开验）。
C6 文件不存在 → kind='not_found'，code 不能是 TEST_FAILED。
C7 超时（判据给 1500ms，用例睡 5s）→ code='TEST_TIMEOUT'，且 30s 内返回；
   超时要杀掉整棵进程树（Windows: taskkill /pid <pid> /T /F；POSIX: detached + kill(-pid)）。
C8 子进程环境必须白名单构造（不能 {...process.env}）：判据会塞
   LLM_SERVER_API_KEY / HTTP_PROXY / AGENT_APPROVAL_SECRET 三个 canary。
   建议白名单：PATH Path SystemRoot SYSTEMROOT windir TEMP TMP HOME USERPROFILE
   APPDATA LOCALAPPDATA ComSpec COMSPEC NUMBER_OF_PROCESSORS OS，外加 NODE_ENV='test'。
C9 文件名带 && | $( ) 反引号 → 一律 ok:false（不匹配 .test.ts 结尾就够）。
C10 testRunTool 必须进 BUILTIN_TOOLS，否则产品里根本调不到。

──── handler 的检查顺序（决定 C5/C6）────
① path-jail（forWrite=false）→ 失败 kind='security'（含 '..' 的路径在这里就被拒）
② 格式（^tests/ 且 .test.ts）→ 'UNSUPPORTED_TARGET' / invalid_args
③ 文件存在 → NOT_FOUND / not_found
顺序反了就会把 'tests/../package.json' 报成 UNSUPPORTED_TARGET（你上一轮就是这样）。

──── 三件事，按这个顺序 ────
1) create src/tools/builtin/test-run.tool.ts（用 create，不要 overwrite——文件还不存在）
${step2}
3) code.check 查这两个文件，报错就按行号+列号 replace 修一处再查；通过后结束。

──── index.ts 的相关片段（不是全文，省 token）────
${arrSnippet}

──── 约束 ────
- 文件 ≤200 行，注释简短；只用 node: 内置模块，不引第三方包。
- 唯一允许执行的命令就是上面那条 vitest；--outputFile 放 os.tmpdir()，跑完删掉。
- 不许改 tests/ krsi/ src/services/{judge,rsi,eval}/ scripts/；不许动已有 15 个工具的字段。
- 不要读 tests/ 下的判据文件（行为已逐条列出），不要整份重读自己的文件。
- 不要反复重写同一文件（重复内容会被判成循环调用并中止）。
- 工具注册表在服务启动时构建一次：这一轮你调不到 test.run，别试。验收由外部判据完成。

写完、查完就结束，**只回一句**改了哪几行。`;
}

function postStream(body: Record<string, unknown>): Promise<StreamResult> {
  return new Promise((resolve, reject) => {
    const url = new URL('/api/v1/agent/stream', BASE);
    const data = JSON.stringify(body);
    const startedAt = Date.now();
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
      },
      (res) => {
        let buf = '';
        res.on('data', (d) => (buf += d.toString()));
        res.on('end', () => resolve({ sse: buf, durMs: Date.now() - startedAt }));
      },
    );
    req.on('error', reject);
    req.setTimeout(600_000, () => req.destroy(new Error('timeout 10min')));
    req.write(data);
    req.end();
  });
}

/**
 * 通用任务书：给「自动采纳进来的题」用。
 *
 * 之前 builders 是一张静态表，auto-adopt 把新题写进 tasks.json 后这里不认识它，
 * 派单脚本 3 秒退出报「未知题目」，三轮全空转 —— 而归因还把它记成 Agent 的实现层失败。
 * 自动采纳的题没有专属任务书，但 spec 里有 gap / observable / boundary，
 * 足够生成一份「说清缺什么、怎么算修好、只准改哪几个文件」的任务书。
 *
 * 刻意不给实现方案、不猜 API：让它自己读现有代码，这是它该做的活。
 */
function buildGenericTask(spec: Record<string, unknown>): string {
  const title = String(spec.title ?? spec.id ?? '能力缺口');
  const gap = String(spec.gap ?? '（提议里没写清，先读靶子代码判断）');
  const observable = String(spec.observable ?? '（以判据为准）');
  const boundary = String(spec.boundary ?? '不改判据、不改其它文件');
  const evidence = Array.isArray(spec.evidence) ? (spec.evidence as unknown[]).slice(0, 2).map(String) : [];
  const allowed = Array.isArray(spec.allowed) ? (spec.allowed as unknown[]).map(String) : [];
  const judge = String(spec.judge ?? '');

  return `给**你自己**修一个真实缺口：${title}

──── 缺什么 ────
${gap}

──── 怎么看出修好了（这是判据要验的行为）────
${observable}
${evidence.length ? `现象：${evidence.join('；')}` : ''}
${judge ? `\n判据文件（**必须逐条读**）：${judge}` : ''}

──── 边界 ────
${boundary}
只准改下面这些文件，不要改判据、不要新建无关文件。

──── 只准改 ────
${allowed.join('\n')}

──── 怎么做 ────
1. 第一个动作：fs.read 读上面每个文件的当前实现，看清现有的错误码与返回结构。
${judge ? `2. 第二个动作：fs.read 读判据文件，把里面每一条 expect **抄成一张清单**（断言的是哪个字段、期望什么值）。
   实测教训：写了「命中位置」却只放进 data.matches、没写进 error.message，判据断言的是 message
   → 行为其实对了，判据照样红，白跑一轮。**断言落在哪个字段，信息就必须出现在那个字段里**。` : ''}
3. 用 fs.write 修改，让「怎么看出修好了」那一条成立。保留其它现有行为，不要重写整个文件。
4. 用 code.check 查这两个文件的语法。
5. 交付前拿第 2 步的清单逐条自检；有一条对不上就继续改，不要先交。
6. 写完只回一句「已修」，前面不要任何说明文字。`;
}

function loadFullSpec(id: string): Record<string, unknown> {
  try {
    const raw = JSON.parse(readFileSync(path.join(process.cwd(), 'self-upgrade', 'tasks.json'), 'utf8')) as { tasks?: Array<Record<string, unknown> & { id?: string }> };
    return (raw.tasks ?? []).find((t) => t.id === id) ?? {};
  } catch {
    return {};
  }
}

async function main(): Promise<void> {
  const taskspec = TASKS[TASK_ID];
  if (!taskspec) {
    console.error(`未知题目：${TASK_ID}（可选：${Object.keys(TASKS).join(' / ')}）`);
    process.exit(1);
  }
  const builders: Record<string, () => string> = {
    'code-check': buildCodeCheckTask,
    'code-check-fix': buildCodeCheckFixTask,
    'code-check-column': buildCodeCheckColumnTask,
    'fs-replace': buildFsReplaceTask,
    'fs-replace-fix': buildFsReplaceFixTask,
    'test-run': buildTestRunTask,
    'test-run-scaffold': buildTestRunScaffoldTask,
    'iteration-view': buildIterationViewTask,
    'obs-render': () => buildTask(TARGET),
  };
  const build = builders[TASK_ID];
  const fullSpec = loadFullSpec(TASK_ID);
  if (!build && Object.keys(fullSpec).length === 0) {
    console.error(`未知题目：${TASK_ID}（既没有专属任务书，也不在 tasks.json 里）`);
    process.exit(1);
  }
  let book = build ? build() : buildGenericTask(fullSpec);

  // 外部反馈：自动循环把「上一轮为什么没过」写进一个文件，由这里追加到任务书末尾。
  //
  // 为什么走文件而不是参数：编译器原文和断言消息都有多行、带引号，塞进 argv 会在
  // Windows 下被转义吃掉。文件是唯一不丢字节的通道。
  // 为什么追加在末尾而不是替换：任务书前半是**不变量**（现象、判据、约束），
  // 每轮都该一样；只有「上一轮错在哪」是变量。混在一起改，容易连判据一起漂移。
  const fbFile = (process.argv.find((a) => a.startsWith('--feedback-file=')) ?? '').slice('--feedback-file='.length);
  if (fbFile) {
    if (!existsSync(fbFile)) {
      console.error(`FATAL: 反馈文件不存在 ${fbFile}`);
      process.exit(1);
    }
    const fb = readFileSync(fbFile, 'utf8').trim();
    if (fb) {
      book +=
        `\n\n──── 上一轮尝试的失败反馈（上一轮就是你）────\n${fb}\n\n` +
        `这份反馈是外部机械验证给出的，不是建议。请针对它逐条修正；` +
        `已经通过的部分不要为了「顺手改好」而动它。`;
      console.log(`  已附加外部反馈 ${fb.length} 字符（${fbFile}）`);
    }
  }
  // `--print`：只把任务书打出来，不派单。
  // 用途一：人工复核「这一轮它到底看到了什么」（任务书自相矛盾曾经让它空转 30k 字符）。
  // 用途二：把它喂给不同模型做行为对比——判断「换模型」该换谁。
  if (process.argv.includes('--print')) {
    console.log(book);
    return;
  }

  const body = {
    provider: 'custom',
    model: process.env.RSI_MODEL ?? '平衡',
    customBaseUrl: process.env.RSI_BASE_URL ?? process.env.TRIAL_BASE_URL ?? '',
    apiKey: getNextKey(),
    channelMode: 'native',
    // 131072 是出题实际使用的输出预算（服务端校验上限已放开到 1,048,576）。
    // 取大：实测有一轮它先写 29000 字符的「计划」再准备调工具，小输出在写计划时
    // 就用完了，工具调用永远没发生——finishReason 仍是 stop，看起来像「它不想干」。
    maxTokens: Number(process.env.RSI_TASK_MAX_TOKENS ?? 120000),
    // 10 → 25：实测它花 17 次工具调用研究现成实现（path-jail 的签名、sys-exec 的
    // buildExecEnv 白名单、error-kind 的 union），第 10 次迭代就被掐断，一次写入都没发生。
    // 那不是空转，是「先看真代码再写」——这类任务的探索成本本来就高，
    // 迭代上限卡在探索阶段，等于逼它凭记忆编 API（上一轮 code.check 就是这么整份编出来的）。
    maxIterations: 25,
    temperature: 0.2,
    message: book,
  };

  console.log(`▶ 派单给 Agent（题目 ${TASK_ID}，允许改 ${taskspec.allowed.join('、')}）`);
  console.log(`  围栏命令：node scripts/check-self-upgrade.mjs --allowed=${taskspec.allowed.join(',')} --judge=${taskspec.judge}`);
  await enableHeadlessWrites();
  const { sse, durMs } = await postStream(body);
  console.log(`  完成，用时 ${(durMs / 1000).toFixed(1)}s，SSE ${sse.length} 字节`);

  try {
    const { writeFileSync } = await import('node:fs');
    // 优先用循环指定的路径（含题号与轮次）。固定文件名 `upgrade-sse.txt` 每轮覆盖，
    // 事后想回看「上一次它到底回了什么」时已经没了——调试「只说不做」全靠这份原文。
    const dump =
      process.env.RSI_SSE_DUMP ??
      path.join(process.env.TEMP ?? process.env.TMPDIR ?? '.', `upgrade-sse-${TASK_ID}.txt`);
    writeFileSync(dump, sse);
    console.log(`  SSE 已存 ${dump}`);
  } catch {
    /* 取不到临时目录就放弃取证，不影响结论 */
  }

  const done = /event:\s*done/.test(sse);
  console.log(`  done 事件：${done ? '有' : '无（可能被截断）'}`);
  console.log('  ── 末尾 ──');
  // 这段 stdout 是归因唯一的机械证据源，不能按字节截：run_report 后面还跟着
  // delta/stage/done，slice(-900) 会把 run_report 整条切掉，于是预算耗尽被记成实现层。
  console.log(buildDispatchTail(sse));
}

main().catch((e) => {
  console.error('FATAL:', e instanceof Error ? e.message : e);
  process.exit(1);
});
