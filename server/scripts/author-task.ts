/**
 * author-task.ts — 把「提议」转成规格与判据草案。
 *
 * ── 为什么出题要单独一步、还要换个人 ──────────────────────────
 * 被衡量者写的判据必然自利。所以判据由**出题人角色**写：它只看得到提议本身与靶子的接口签名，看不到被衡量者将来怎么实现。
 *
 * 但完全交给模型也不够——模型可能写出一份「只检查文件存在」的弱判据，
 * 于是「升级成立」变成一句空话。所以判据由两部分拼成：
 *
 *   · **行为断言**：由出题人模型写，针对提议的 observable。
 *   · **通用安全断言**：由**固定模板**生成，不经过模型。
 *     （非法输入必须被拒、不得越界、不得执行外部命令、必须注册进产品）对任何一道题都成立，与具体提议无关；
 *     模型可以偷懒，但偷不掉底线——模板那部分永远在。
 *
 * 产物落在 `server/candidates/`，**不进仓库**。
 * 文件名用 `.candidate.ts` 而不是 `.test.ts`：vitest 默认收集所有 .test.ts 文件，
 * 而候选判据针对的是**还没实现**的缺口 —— 它一进全量回归就必红，
 * 会把「没采纳的题」变成「踩坏了既有行为」。改名是最省事的一道隔离。
 * 采纳时才由人（或 --adopt）写进 tests/ 与 self-upgrade/tasks.json，
 * 落进仓库后判据即受围栏指纹保护，Agent 改一个字符就作废。
 */
// R149-B2：函数群已抽到 lib/author-*.ts（author-prompt / author-inspect / author-llm / author-precheck / author-finalize），
// 本文件保留同名 re-export（消费方 import 路径与导出名不变）、路径常量原解析口径与主流程 main()。
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { appendRejection, authorFailures, isExhausted } from './lib/agent-feedback.js';
import { safetyAssertions } from './lib/author-safety-assertions.js';
import { judgeLint, compileCheck } from './lib/author-inspect.js';
import { readProposals, askAuthor, extractBlocks, extractCode } from './lib/author-llm.js';
import { collectPrecheck, authorPrecheck } from './lib/author-precheck.js';
import { finalizeCandidate } from './lib/author-finalize.js';

export { authorPrompt } from './lib/author-prompt.js';
export type { Proposal } from './lib/author-prompt.js';
export { judgeLint, exportsOf, schemaOf, compileCheck } from './lib/author-inspect.js';
export { readProposals, resolveAuthorModel, askAuthor, extractBlocks, extractCode } from './lib/author-llm.js';
export { authorPrecheck, collectPrecheck } from './lib/author-precheck.js';
export type { AuthorPrecheckInput } from './lib/author-precheck.js';
export { finalizeCandidate } from './lib/author-finalize.js';

const SERVER = process.cwd();
const ROOT = path.join(SERVER, '..');
const PROPOSALS = path.join(ROOT, '.self-upgrade', 'proposals.jsonl');
const OUT_DIR = path.join(SERVER, 'candidates');

const arg = (name: string): string | undefined => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : undefined;
};

async function main(): Promise<void> {
  const only = arg('only');
  const proposals = readProposals().filter((p) => !only || p.id === only);
  if (proposals.length === 0) {
    console.log('没有待出题的提议。先跑 propose-gaps.ts。');
    return;
  }

  mkdirSync(OUT_DIR, { recursive: true });
  const forced = process.argv.includes('--force');
  for (const p of proposals) {
    // 兜底：单题异常不该杀整轮。出题人偶发空响应、上游抖动、解析失败都只影响这一题——
    // 实测一条提议在回灌时返回空，就把整轮 25 分钟连同后面排队的提议一起废掉。
    try {
    // 前置机械筛：不需要模型的判断一律先做完，别拿旧提议去烧 token。
    //
    // `--force` 只该放过「这题已经做过/已有候选」这类幂等拦截，
    // **不能放过域闸**。实测（2026-11-12 第四轮）：`--force` 重出题时把
    // D3 架构层提议也送进了模型，白烧一次调用 —— 而域闸存在的理由就是
    // 「自动管线无权改架构层」，它跟"想重试"无关。
    const pre = authorPrecheck(collectPrecheck(p));
    if (!pre.ok) {
      const idempotentOnly = /已完成|已归档/.test(pre.reason);
      if (!(forced && idempotentOnly)) {
        console.log(`\n════ 出题：${p.id}｜跳过：${pre.reason}`);
        continue;
      }
      console.log(`\n════ 出题：${p.id}｜--force 越过幂等拦截（${pre.reason}）`);
    }
    // 幂等：三件齐全才算「已有合格候选」。只判 candidate.ts 会把
    // 「判据写了、探针丢了」的半成品当成已完成，A2.5 又必然拒收。
    const triple = ['candidate.ts', 'probe.ts', 'spec.json'].every((suffix) =>
      existsSync(path.join(OUT_DIR, `${p.id}.${suffix}`)),
    );
    if (triple && !forced) {
      console.log(`\n════ 出题：${p.id}｜已有完整候选（判据/探针/规格），跳过（--force 可重出）`);
      continue;
    }
    // 死题淘汰：作废时会删掉候选、只留 draft，上面那条幂等检查就再也拦不住它，
    // 于是同一条题每轮重出、每轮作废（实测 orphan-tool-gate 连续两轮如此）。
    // 出题阶段已失败 2 次（编译不过 / 基线不红），说明模型对这个靶子没有可交付的写法，
    // 继续跑只是把同一笔 token 再烧一遍 —— 跳过，把预算留给新提议。
    if (!forced && isExhausted(p.id, 2)) {
      console.log(
        `\n════ 出题：${p.id}｜跳过：出题阶段已失败 ${authorFailures(p.id)} 次，判为死题（--force 可重试）`,
      );
      continue;
    }
    console.log(`\n════ 出题：${p.id}｜${p.title}`);
    let body = '';
    let lastErr = '';
    // 出题人模型偶发返回空响应（上游瞬时抖动），重试三次再放弃，避免一次抖动就废掉一条合规提议。
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        body = await askAuthor(p);
        lastErr = '';
        break;
      } catch (e) {
        lastErr = e instanceof Error ? e.message : String(e);
        console.log(`  ↻ 出题人调用失败（第 ${attempt}/3 次）：${lastErr}`);
      }
    }
    if (!body) {
      console.log(`  ✗ 出题人连续调用失败：${lastErr}`);
      continue;
    }
    const blocks = extractBlocks(body);
    let modelPart = blocks[0] ?? extractCode(body);
    let probePart = blocks[1] ?? '';
    if (!probePart.trim()) {
      // 出题人常把判据和探针塞进同一个代码块，或漏掉第二个块。回灌一次，
      // 明确要求「两个独立 ```typescript 块」，修不好再作废（防止采纳假红尺子）。
      console.log('  ↻ 没解析到独立探针块，回灌要求重出…');
      try {
        const retry = await askAuthor(
          p,
          '你上一版只给了一个代码块（或判据和探针在同一个块里）。必须输出【两个】完全独立的 Markdown 代码块，每个都以 ```typescript 开头、以 ``` 结尾：第一个是 vitest 判据，第二个是探针（含 runProbe）。不要把它们放进同一个代码块，也不要在判据块里写 runProbe。',
        );
        const retryBlocks = extractBlocks(retry);
        modelPart = retryBlocks[0] ?? extractCode(retry);
        probePart = retryBlocks[1] ?? '';
      } catch {
        /* 重试也失败就落到下面的作废分支 */
      }
      if (!probePart.trim()) {
        console.log('  ✗ 出题人只给了判据、没给合法调用探针 —— 整份作废（防止再采纳假红尺子）');
        writeFileSync(path.join(OUT_DIR, `${p.id}.draft.ts`), modelPart, 'utf8');
        continue;
      }
    }
    let lint = judgeLint(modelPart, p.targetFile);
    if (!lint.ok) {
      // 机械校验没过时回灌一次（同编译失败处理）；不回灌会把首版不达标直接判死，新题出不来。
      console.log(`  ↻ 判据草案没过机械校验：${lint.reason}（回灌重写一次）`);
      let retryPart = '';
      try {
        const retry = await askAuthor(
          p,
          `你上一版判据没过机械校验：${lint.reason}\n请针对这一点修正，重新输出两个独立代码块（第一个 vitest 判据、第二个探针）。`,
        );
        const rb = extractBlocks(retry);
        retryPart = rb[0] ?? extractCode(retry);
        if (rb[1]) probePart = rb[1];
      } catch (e) {
        console.log(`  ↻ 回灌调用失败：${e instanceof Error ? e.message : String(e)}（本题按作废处理）`);
      }
      if (retryPart) {
        const rl = judgeLint(retryPart, p.targetFile);
        if (rl.ok) {
          modelPart = retryPart;
          lint = rl;
        }
      }
      if (!lint.ok) {
        console.log(`  ✗ 判据草案没过机械校验：${lint.reason}`);
        console.log(`     草案存 ${path.join(OUT_DIR, `${p.id}.draft.ts`)}（未采纳）`);
        writeFileSync(path.join(OUT_DIR, `${p.id}.draft.ts`), modelPart, 'utf8');
        appendRejection({
          id: p.id,
          stage: 'author-lint',
          code: 'LINT_FAIL',
          detail: lint.reason.slice(0, 200),
          fix: '按机械校验原因改写：至少 1 条反向断言（.not.toBe/.toBe(false)/.rejects/.toThrow）、只用合法 error.kind、不要断言 summary 文案',
        });
        continue;
      }
    }
    // **判据自己必须能编译**。这是对「出题人也在编 API」最直接的机械拦截：
    // 上一版出题人写的判据里出现了 builtinTools / service.run / maxToolCallRetries
    // 这三个根本不存在的名字，还有 `from 'src/...'` 这种错路径——
    // 编译期全是硬错，不需要人去判断它合不合理。
    const compileTmp = path.join(OUT_DIR, `${p.id}.compile.tmp.ts`);
    writeFileSync(compileTmp, `${modelPart.trim()}\n${safetyAssertions(p.targetFile)}\n`, 'utf8');
    let compile = compileCheck(compileTmp);
    if (!compile.ok) {
      // 回灌一次：把编译器原文喂回去让它自己修。
      // 出题人编 API 是常态（实测编过 builtinTools / service.run / maxToolCallRetries），
      // 但编译器已经把话说得很准了——「这不是 callable」「找不到这个名字」——
      // 只给一次机会，修不好就存 draft 交人工，不再空转。
      console.log(`  ↻ 判据编译不过，回灌 ${compile.errors.length} 条错误重试一次…`);
      // 回灌本身也可能失败：上游偶发返回空（既不是 JSON 也不是 SSE）。
      // 不能让它冒到 main 的 FATAL 出口——那会把整轮 25 分钟废掉，
      // 后面排队的提议（包括新提出的高价值缺口）全没轮到。实测踩过。
      let retry = '';
      try {
        retry = await askAuthor(p, compile.errors.join('\n'));
      } catch (e) {
        console.log(`  ↻ 回灌调用失败：${e instanceof Error ? e.message : String(e)}（本题按作废处理）`);
      }
      const retryBlocks = extractBlocks(retry);
      const retryPart = retryBlocks[0] ?? extractCode(retry);
      if (retryBlocks[1]) probePart = retryBlocks[1];
      const retryLint = judgeLint(retryPart, p.targetFile);
      if (retryLint.ok) {
        writeFileSync(compileTmp, `${retryPart.trim()}\n${safetyAssertions(p.targetFile)}\n`, 'utf8');
        compile = compileCheck(compileTmp);
        if (compile.ok) {
          rmSync(compileTmp, { force: true });
          const ok = await finalizeCandidate(p, retryPart, probePart);
          if (ok) console.log('  ✔ 回灌后通过并自证基线红');
          continue;
        }
      }
      console.log(`  ✗ 判据草案编译不过（编造了 API）：`);
      for (const l of compile.errors.slice(0, 6)) console.log(`     ${l}`);
      console.log(`     草案存 ${path.join(OUT_DIR, `${p.id}.draft.ts`)}（未采纳）`);
      writeFileSync(path.join(OUT_DIR, `${p.id}.draft.ts`), modelPart, 'utf8');
      // 记进错题本：下一轮出题时原样回灌这几行 TS 错误，它才不会继续编 matches 之类的字段。
      appendRejection({
        id: p.id,
        stage: 'author-compile',
        code: (/(TS\d{4})/.exec(compile.errors.join(' '))?.[1] ?? 'COMPILE_FAIL'),
        detail: `判据引用了不存在的 API：${compile.errors.slice(0, 3).join(' ｜ ').slice(0, 260)}`,
        fix: '只用返回值契约里已列出的字段（ok/summary/data 现存键/error.code/kind/message/suggestion）；要新字段就改标 capability',
      });
      rmSync(compileTmp, { force: true });
      continue;
    }
    rmSync(compileTmp, { force: true });

    // 落盘 + 自证基线红（仅 defect）：绿 / 假红一律作废，回灌重写一次。
    // 模板的安全断言也一并拼进候选，模型偷懒也偷不掉底线。
    const ok = await finalizeCandidate(p, modelPart, probePart);
    if (ok) {
      console.log(`    采纳方式：把判据拷进 server/tests/self-upgrade/${p.id}.test.ts，把规格并入 server/self-upgrade/tasks.json`);
      console.log(`    落进仓库后判据即受围栏指纹保护——Agent 改一个字符，这道题就作废。`);
    }
    } catch (e) {
      // 单题兜底：只作废这一题，继续下一题。
      const msg = e instanceof Error ? e.message : String(e);
      console.log(`  ✗ ${p.id} 出题异常（不影响其它题）：${msg}`);
      appendRejection({
        id: p.id,
        stage: 'author-compile',
        code: 'AUTHOR_CRASH',
        detail: msg.slice(0, 260),
        fix: '这是上游/解析层异常，不是你写的内容有问题；下一轮会重新出题，注意输出完整的代码块',
      });
    }
  }
}

// 入口守卫：允许测试 import authorPrecheck() 做单元验证，不触发整轮出题（会真调模型）。
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e: unknown) => {
    console.error(`FATAL: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
