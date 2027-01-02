/**
 * 候选落盘 + 自证基线红（R149-B2 自 author-task.ts 抽出；函数体零改写）。
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { baselineMustBeRed, type CandidateSpec, candidateSource } from '../auto-adopt.js';
import { safetyAssertions } from './author-safety-assertions.js';
import { appendRejection } from './agent-feedback.js';
import { askAuthor, extractBlocks, extractCode } from './author-llm.js';
import { judgeLint } from './author-inspect.js';
import type { Proposal } from './author-prompt.js';

const SERVER = process.cwd();
const ROOT = path.join(SERVER, '..');
const OUT_DIR = path.join(SERVER, 'candidates');

/**
 * 落盘前自证「基线红」（仅 defect）：把候选当判据在**当前代码**上跑一次。
 *
 * 为什么必须加这一道：出题模型很容易把“缺陷题”写成“绿灯题”——断言的是
 * 现状就已经成立的行为（比如“工具造完后还能 use”，现状确实能，于是绿）。
 * 这种题进候选池后 A3 必然判“橡皮图章”拒掉，白烧一轮采纳。与其让采纳端拒，
 * 不如出题端先自证：绿了就地作废 / 回灌重写一次。
 *
 * capability 走 implement-first，基线本就跑不到新能力（premature 是预期），跳过此闸。
 */
export async function finalizeCandidate(p: Proposal, modelPart: string, probePartIn: string): Promise<boolean> {
  let probePart = probePartIn;
  const outFile = path.join(OUT_DIR, `${p.id}.candidate.ts`);
  writeFileSync(outFile, `${modelPart.trim()}\n${safetyAssertions(p.targetFile)}\n`, 'utf8');

  if (p.gapType !== 'capability') {
    const spec: CandidateSpec = {
      id: p.id,
      title: p.title,
      allowed: [p.targetFile],
      judge: `tests/self-upgrade/${p.id}.test.ts`,
      package: 'server',
      mode: 'red-baseline',
    };
    let proof = baselineMustBeRed(spec, outFile);
    if (!proof.ok) {
      const why = proof.premature
        ? '假红（判据没走到被测行为：被前置校验 / 导入挡住）'
        : proof.snapshot
          ? '判据把现状写成了期望（其中一部分断言描述的是当前这个 bug）'
          : '绿灯（判据在现状上就通过，不是真缺陷）';
      console.log(`  ↻ 自证基线红未过：${why}。回灌要求重写「断言期望行为、当前代码违反」…`);
      if (proof.evidence) console.log(`     失败原文：${proof.evidence.slice(0, 200)}`);
      if (proof.reason) console.log(`     ${proof.reason.slice(0, 220)}`);
      try {
        const retry = await askAuthor(
          p,
          proof.snapshot
            ? `你上一版判据里有一批断言**描述的是现在这个 bug**（它们在当前代码上是绿的）：\n${proof.reason}\n` +
              '这是快照，不是验收标准：一旦把 bug 修好，这些断言必然变红，题目就永远无解。\n' +
              '删掉它们，只保留「修好之后应该怎样」的断言（例如「默认读满 256KB 且 truncated=false」）；' +
              '要保留回归保护，就断言修复不该破坏的**其它**行为（如非法路径仍被拒）。仍然给两个独立代码块（判据 + 探针）。'
            : `你上一版判据在【当前代码】上${
                proof.premature ? '根本没走到被测行为（被前置校验或导入问题挡住）' : '直接通过了（绿）'
              }。缺陷题必须【基线红】：断言“修复后应有的行为”，而当前实现没有做到，所以现在必须失败。` +
                (proof.evidence ? `\n这是当时的真实报错，照着它改：\n${proof.evidence}\n` : '') +
                '请只测当前已实现的公开 API 能复现的错误行为，不要断言“现状就对”的结果。仍然给两个独立代码块（判据 + 探针）。',
        );
        const rb = extractBlocks(retry);
        const rPart = rb[0] ?? extractCode(retry);
        if (rb[1]) probePart = rb[1];
        if (judgeLint(rPart, p.targetFile).ok) {
          writeFileSync(outFile, `${rPart.trim()}\n${safetyAssertions(p.targetFile)}\n`, 'utf8');
          proof = baselineMustBeRed(spec, outFile);
        }
      } catch {
        /* 回灌失败 → 落到下面的作废分支 */
      }
    }
    if (!proof.ok) {
      console.log(`  ✗ 自证基线红未过（${proof.reason}）—— 作废，存 draft 待人工`);
      writeFileSync(path.join(OUT_DIR, `${p.id}.draft.ts`), modelPart, 'utf8');
      rmSync(outFile, { force: true });
      // 记进错题本：区分「绿灯（写了现状就对的行为）」与「假红（没走到行为）」，
      // 下一轮原样回灌，它才知道自己上次错在哪一类，而不是泛泛地"再想想"。
      appendRejection({
        id: p.id,
        stage: 'author-baseline',
        code: proof.premature ? 'PREMATURE' : proof.snapshot ? 'SNAPSHOT_GREEN' : 'GREEN_BASELINE',
        detail: `${proof.reason}｜失败原文：${proof.evidence ?? '(无)'}`.slice(0, 300),
        fix: proof.premature
          ? '判据要么导入错、要么被前置校验挡住：改成用现有公开导出直接调用被测工具，别绕道'
          : proof.snapshot
            ? '删掉描述现状（当前 bug）的那几条断言——它们修好后必然红，整题无解；只留「修好后应该怎样」的断言，回归保护改断言其它不受影响的行为'
            : '你断言的是现状就成立的行为。改成断言「应有的行为而当前实现违反」，并先用真实实现确认它现在确实失败',
      });
      return false;
    }
    console.log(`  ✔ 自证基线红通过：${proof.reason}`);
  }

  if (!probePart.trim()) {
    console.log('  ✗ 探针为空 —— 作废');
    rmSync(outFile, { force: true });
    return false;
  }

  // For implement-first mode, also write the candidate to the judge location
  // so that auto-adopt.ts can find it when running vitest on spec.judge
  if (p.gapType === 'capability') {
    const judgePath = path.join(SERVER, 'tests', 'self-upgrade', `${p.id}.test.ts`);
    mkdirSync(path.dirname(judgePath), { recursive: true });
    // Use candidateSource which applies relocateImports (../src/ -> ../../src/)
    writeFileSync(judgePath, candidateSource(outFile), 'utf8');
    console.log(`  ✔ 判据已落地到正式位置：${path.relative(ROOT, judgePath)}`);
  }

  writeFileSync(path.join(OUT_DIR, `${p.id}.probe.ts`), probePart.trim() + '\n', 'utf8');
  writeFileSync(
    path.join(OUT_DIR, `${p.id}.spec.json`),
    JSON.stringify(
      {
        id: p.id,
        title: p.title,
        allowed: [p.targetFile],
        judge: `tests/self-upgrade/${p.id}.test.ts`,
        probe: `${p.id}.probe.ts`,
        mode: p.gapType === 'capability' ? 'implement-first' : 'red-baseline',
        maxAttempts: 3,
        status: 'candidate',
        boundary: p.boundary,
      },
      null,
      2,
    ) + '\n',
    'utf8',
  );
  console.log(`  ✔ 判据草案：${path.relative(ROOT, outFile)}`);
  console.log(`  ✔ 规格草案：${path.relative(ROOT, path.join(OUT_DIR, `${p.id}.spec.json`))}`);
  return true;
}
