/**
 * 提议读取 + 出题人模型解析 / 调用 + 代码块抽取（R149-B2 自 author-task.ts 抽出；函数体零改写）。
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { acquireRateLimit } from '../../src/providers/rate-limit.js';
import { getNextKey } from './api-key-pool.js';
import { withVendorPrefix } from './resolve-model.js';
import { authorPrompt, type Proposal } from './author-prompt.js';
import { exportsOf } from './author-inspect.js';

const SERVER = process.cwd();
const ROOT = path.join(SERVER, '..');
const PROPOSALS = path.join(ROOT, '.self-upgrade', 'proposals.jsonl');

export function readProposals(): Proposal[] {
  if (!existsSync(PROPOSALS)) return [];
  return readFileSync(PROPOSALS, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l) as Proposal;
      } catch {
        return null;
      }
    })
    .filter((p): p is Proposal => p !== null);
}

/**
 * 出题人模型解析（纯函数，可单测）。回退链：
 *   环境变量 RSI_AUTHOR_MODEL → .env 的 RSI_AUTHOR_MODEL → .env 的 TRIAL_MODEL → gpt-4o。
 * 关键：.env 不会被自动注入 process.env，所以必须也走 get() 读文件，
 * 否则回退到 gpt-4o（NVIDIA 上没有 → 404 page not found，整条作者链路静默失败）。
 * 这一条在 2026-11-12 实打实地坑过一次：作者步骤一直报「出题人调用失败」，
 * 根因是模型悄悄回退成 NVIDIA 不存在的 gpt-4o。
 */
export function resolveAuthorModel(envTxt: string, env: NodeJS.ProcessEnv = process.env): string {
  const get = (k: string): string => {
    const m = new RegExp(`^${k}=(.*)$`, 'm').exec(envTxt);
    return m ? m[1]!.trim() : '';
  };
  // 用 || 而非 ??：get() 对缺失键返回 ''，'' ?? x 不会触发回退，会卡在 ''。
  // 这一条被单测抓出过 —— 若 .env 没写 RSI_AUTHOR_MODEL，链本应落到 TRIAL_MODEL，
  // 却会停在 ''，导致 askAuthor 拿空模型名去打 NVIDIA → 404。
  const fromEnv = (env.RSI_AUTHOR_MODEL ?? '').trim();
  const fromFile = (get('RSI_AUTHOR_MODEL') || get('TRIAL_MODEL')).trim();
  return withVendorPrefix(fromEnv || fromFile || 'gpt-4o');
}

/** 调出题人模型写判据。 */
export async function askAuthor(p: Proposal, feedback?: string): Promise<string> {
  const envTxt = existsSync(path.join(SERVER, '.env')) ? readFileSync(path.join(SERVER, '.env'), 'utf8') : '';
  const get = (k: string): string => {
    const m = new RegExp(`^${k}=(.*)$`, 'm').exec(envTxt);
    return m ? m[1]!.trim() : '';
  };
  const base = (process.env.RSI_BASE_URL || get('RSI_BASE_URL') || get('TRIAL_BASE_URL')).replace(/\/$/, '');
  const key = getNextKey();
  // 模型回退链见 resolveAuthorModel()。
  const model = resolveAuthorModel(envTxt);

  // 统一出网限速（与 agent-loop 共用同一 host 的 40/min 计数），避免触发上游 429。
  await acquireRateLimit(base);
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      // 4096 不够：这是推理模型，思考全在 reasoning_content 里。提示词变肥之后
      // （契约 + 错题 + 正例 + 真实 schema + 导出签名），推理常常吃掉 4k 以上，
      // 于是 content 返回 null、只有 reasoning_content —— 表现为「出题人返回空内容」，
      // 连试三次都一样，看起来像上游坏了，其实是预算被思考吃光；RSI_AUTHOR_MAX_TOKENS 可调大，默认 131072。
      max_tokens: Number(process.env.RSI_AUTHOR_MAX_TOKENS ?? 120000),
      temperature: 0.2,
      messages: [{ role: 'user', content: authorPrompt(p, exportsOf(p.targetFile), feedback) }],
    }),
  });
  // 先读全文再解析：NVIDIA 偶尔回 SSE 流或拼接 JSON，res.json() 会整段失败。
  // 健壮起见两种形态都吃得下（流式增量 content + 标准 message）。
  const raw = await res.text();
  let content = '';
  let errMsg = '';
  let finish = '';
  try {
    const j = JSON.parse(raw) as {
      choices?: { message?: { content?: string; reasoning_content?: string }; finish_reason?: string }[];
      error?: { message?: string };
    };
    if (j.error) errMsg = j.error.message ?? '';
    content = j.choices?.[0]?.message?.content ?? '';
    finish = j.choices?.[0]?.finish_reason ?? '';
  } catch {
    // SSE 形态：逐行抽 data:，拼接 delta.content
    let buf = '';
    for (const line of raw.split('\n')) {
      const s = line.trim();
      if (!s.startsWith('data:')) continue;
      const payload = s.slice(5).trim();
      if (payload === '[DONE]' || !payload) continue;
      try {
        const j = JSON.parse(payload) as { error?: { message?: string }; choices?: { delta?: { content?: string }; message?: { content?: string } }[] };
        if (j.error) errMsg = j.error.message ?? errMsg;
        const d = j.choices?.[0]?.delta?.content;
        if (typeof d === 'string') buf += d;
        const m = j.choices?.[0]?.message?.content;
        if (typeof m === 'string' && !buf) buf = m;
      } catch { /* 跳过坏行 */ }
    }
    content = buf;
  }
  if (errMsg) throw new Error(errMsg);
  // 排障开关：空响应时把上游原始返回打出来。上游可能回 200 但 choices 为空、
  // 或回了非预期结构（安全过滤 / 截断 / 空 delta），不看到原文只能瞎猜。
  if (!content && process.env.RSI_DEBUG_RAW) {
    console.log(`[author] HTTP ${res.status} finish=${finish || '?'} raw(${raw.length}B): ${raw.slice(0, 1200)}`);
  }
  // 区分两种「空」：被 token 预算截断（可救：加预算/精简提示词）vs 上游真的没给内容。
  // 不区分的话，三次重试都是同一个必然失败，最后只剩一句"上游空响应"，看不出该改什么。
  if (!content && finish === 'length') {
    throw new Error('出题人被 token 预算截断（finish_reason=length）—— 推理占满 max_tokens，未留下正文');
  }
  if (!content) throw new Error('出题人返回空内容（既非标准 JSON 也非 SSE 流）');
  return content;
}

/** 取出全部代码块。出题人现在要交两份：判据 + 探针。 */
export function extractBlocks(text: string): string[] {
  return [...text.matchAll(/```(?:ts|typescript)?\n([\s\S]*?)```/g)].map((m) => m[1] ?? '').filter((b) => b.trim().length > 0);
}

/** 从模型输出里取出代码块或整段文本。 */
export function extractCode(text: string): string {
  const fence = /```(?:ts|typescript)?\n([\s\S]*?)```/.exec(text);
  if (fence?.[1]) return fence[1];
  const start = text.indexOf('import');
  return start >= 0 ? text.slice(start) : text;
}
