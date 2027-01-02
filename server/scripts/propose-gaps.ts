/**
 * propose-gaps.ts — 让 Agent 自己提名下一个该修的能力缺口。
 *
 * ── 为什么只能「提名」不能「出题」 ─────────────────────────────
 * 判据一旦由被衡量者自己写，它就会写一份让自己通过的判据——这是自利的，
 * 而且外置判据的全部意义（尺子在它够不到的地方）会被这一步抵消。
 *
 * 所以职责切得很死：
 *   · Agent（被衡量者）：只回答「**缺什么**」，给现象、给证据、给候选文件。
 *     它**不产出判据**，也**不写任何文件**。
 *   · 循环（本脚本）：把它的回答解析后写进 .self-upgrade/proposals.jsonl。
 *     那个目录在沙箱根之外（沙箱根 = server/），Agent 自己写不到。
 *   · 出题（author）：把提议转成规格与判据，这一步是独立环节，见 author-task.ts。
 *
 * ── 它拿到的输入 ────────────────────────────────────────────
 * 1) 现在有哪些工具（真实清单，来自运行中的服务）
 * 2) 最近的失败归因（来自账本，按层聚合）——**这就是闭环**：
 *    它知道上一轮卡在「行为层空转」还是「资源层预算耗尽」，
 *    于是提的缺口会指向真正的短板，而不是随口编一个。
 * 3) 已经做过哪些题（避免重复提议）
 *
 * 输出：一条 JSON，字段固定。没有 judge / allowed 之类的字段——
 * 不是靠提示词说「不许写」，是 schema 里根本没有这两个位置。
 */

import { existsSync, appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDomain } from '../src/services/rsi/change-domain.js';
import { TOOL_CONTRACT, appendRejection, recentExemplars, recentRejections } from './lib/agent-feedback.js';
import { PROTECTED_PATHS, isProtected } from './lib/protected-paths.js';
import { formatResult } from './lib/propose-result.js'; import { resolveModel } from './lib/resolve-model.js'; import { getNextKey } from './lib/api-key-pool.js';
import { buildProposePrompt } from './lib/propose-prompt.js';
export { buildProposePrompt } from './lib/propose-prompt.js';

const SERVER = process.cwd();
const ROOT = path.join(SERVER, '..');

// 凭证与上游地址只从 .env / 进程环境读，源码里不写（与 env.ts 同一口径）。
// 少了这一步，请求会以 VALIDATION_ERROR 结束：apiKey / customBaseUrl 都是空的。
const envPath = path.join(SERVER, '.env');
if (existsSync(envPath)) process.loadEnvFile(envPath);
const PROPOSALS = path.join(ROOT, '.self-upgrade', 'proposals.jsonl');
const LEDGER = path.join(ROOT, '.self-upgrade', 'ledger.jsonl');
const TASKS = path.join(SERVER, 'self-upgrade', 'tasks.json');
const BACKLOG = path.join(SERVER, 'self-upgrade', 'backlog.json');

const BASE = (process.env.UPGRADE_BASE ?? 'http://127.0.0.1:8099').replace(/\/$/, '');
const MODEL = resolveModel();

const arg = (name: string): string | undefined => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : undefined;
};

interface Proposal {
  id: string;
  title: string;
  gap: string;
  evidence: string[];
  targetFile: string;
  observable: string;
  boundary: string;
  /**
   * 靶子落在某道 done 题的 allowed 里时必填：说清「现有判据为什么没覆盖这个新输入」。
   * 空着会被机械筛拒——这是为了防止把已经修好的缺陷再提名一遍。
   */
  notCoveredReason?: string;
  /**
   * 缺口类型，决定后续出题/采纳走哪条管线：
   *   defect     —— 现有能力在部分输入下行为错误/不安全/不符合预期，能用**现有**公开 API 复现验证。
   *                这类最优先，判据走 red-baseline：在现状上必须红，采纳后成为回归尺。
   *   capability —— 现在确实做不到、需要新增 API/字段/导出才能满足的功能。
   *                走 implement-first：先由 agent 实现该能力，再验证判据变绿后采纳。
   */
  gapType: 'defect' | 'capability';
}

function request(method: string, p: string, base = BASE): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = new URL(p, base);
    const req = http.request(
      { hostname: url.hostname, port: url.port, path: url.pathname + url.search, method },
      (res) => {
        let buf = '';
        res.on('data', (d) => (buf += d.toString()));
        res.on('end', () => resolve(buf));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

/** 账本里的失败按层聚合：它要知道自己卡在哪一层。 */
function failureDigest(): string {
  if (!existsSync(LEDGER)) return '（账本还没有失败记录）';
  const rows = readFileSync(LEDGER, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l) as Record<string, unknown>;
      } catch {
        return {};
      }
    })
    .filter((r) => r.verdict === 'failed' && typeof r.layer === 'string');
  if (rows.length === 0) return '（没有带归因的失败）';
  const byLayer: Record<string, number> = {};
  const byCode: Record<string, number> = {};
  for (const r of rows) {
    byLayer[r.layer as string] = (byLayer[r.layer as string] ?? 0) + 1;
    byCode[r.code as string] = (byCode[r.code as string] ?? 0) + 1;
  }
  const fmt = (o: Record<string, number>): string =>
    Object.entries(o)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k}×${v}`)
      .join(' ');
  return `层分布 ${fmt(byLayer)}；原因码 ${fmt(byCode)}`;
}

/**
 * 已知缺口池（人维护）。
 *
 * 为什么需要它：让模型「自由提名」时，它经常直接回 `{"id":"none"}`——
 * 不是没有缺口，而是它不知道系统自己登记了哪些。
 * 而缺口其实一直摆在那里：宣言第 10 节的 UNEXEC 清单就是一份现成的池子。
 * 有了池子，它的活从「凭空想一个」变成「从已知缺口里挑一个能落地的」，
 * 并说清为什么现在挑它。
 */
function backlogDigest(): string {
  if (!existsSync(BACKLOG)) return '（缺口池为空）';
  try {
    const j = JSON.parse(readFileSync(BACKLOG, 'utf8')) as {
      items?: { id: string; title: string; why: string; targetHint?: string; size?: string; agentActionable?: boolean }[];
    };
    // 只把「能做」的交给它：靶子在 scripts/ 或 judge/ 下的缺口改的是尺子，只能人做。
    // 混在一起给它，它会挑一条看着最该做的、然后必然被机械筛挡掉——白跑一轮。
    const items = (j.items ?? []).filter(
      (i) => i.agentActionable === true && (i as { status?: string }).status !== 'done',
    );
    if (items.length === 0) return '（当前没有可自动做的缺口，需要人工补题）';
    return items
      .map((i) => `· ${i.id}｜${i.title}（规模 ${i.size ?? '?'}，靶子参考 ${i.targetHint ?? '?'}）\n  为什么算缺口：${i.why}`)
      .join('\n');
  } catch {
    return '（缺口池读取失败）';
  }
}

interface DoneTask {
  id: string;
  title: string;
  strengthens: string;
  allowed: string[];
  judge: string;
}

/** 读已经结题的题目（真实真源：tasks.json）。读不到时返回空表，不让提议流程崩掉。 */
export function loadDoneTasks(file: string = TASKS): DoneTask[] {
  if (!existsSync(file)) return [];
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as {
      tasks?: { id?: string; title?: string; strengthens?: string; allowed?: string[]; judge?: string; status?: string }[];
    };
    return (raw.tasks ?? [])
      .filter((t) => t.status === 'done' && Array.isArray(t.allowed) && t.allowed.length > 0)
      .map((t) => ({
        id: String(t.id ?? ''),
        title: String(t.title ?? ''),
        strengthens: String(t.strengthens ?? ''),
        allowed: t.allowed!.map(String),
        judge: String(t.judge ?? ''),
      }))
      .filter((t) => t.id);
  } catch {
    return [];
  }
}

/**
 * 从判据文件里抽 `it('…')` 标题。
 * 这是「判据到底断言了什么」唯一可机械提取的摘要——比只给文件名更能挡住重复提名。
 */
export function judgeCaseTitles(judge: string, max = 3, serverRoot: string = SERVER): string[] {
  if (!judge) return [];
  const file = path.join(serverRoot, judge);
  if (!existsSync(file)) return [];
  let src = '';
  try {
    src = readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const out: string[] = [];
  const re = /\b(?:it|test)\s*\(\s*(['"`])([^'"`\n]{4,160})\1/g;
  for (const m of src.matchAll(re)) {
    const title = m[2].replace(/\s+/g, ' ').trim();
    if (title && !out.includes(title)) out.push(title);
    if (out.length >= max) break;
  }
  return out;
}

/** 某靶子被哪些 done 题覆盖（按 allowed 精确匹配）。 */
export function coveringDoneTasks(targetFile: string, file: string = TASKS): DoneTask[] {
  return loadDoneTasks(file).filter((t) => t.allowed.includes(targetFile));
}

/** 已结题摘要：保留全部 id、标题与靶子，不膨胀判据路径/断言标题。 */
export function doneTasks(file: string = TASKS): string {
  const tasks = loadDoneTasks(file);
  if (tasks.length === 0) return '（无）';
  return tasks
    .map((t) => `· ${t.id}｜${t.title.slice(0, 80)}（靶子 ${t.allowed.slice(0, 4).join('、')}）`)
    .join('\n');
}

/**
 * 靶子是否落在**可自动采纳的 D1 域**（src/tools/ 或 src/utils/ 下的叶子能力）。
 *
 * 自动管线（无人值守、无人批）只允许 D1：D2 首次需人批、D3 每次需人批、D4 是尺子
 * 严禁自动改。所以提议若指向 D2/D3，A4 域闸必然拦下 —— 与其让采纳端拒、白烧一轮，
 * 不如在提议端就只给 / 只收 D1 靶子。这条是纯函数，便于单测自证。
 */
export function isAdoptableTarget(file: string): boolean {
  return checkDomain({ files: [file], trigger: 'schedule', humanApproved: false }).ok;
}

/**
 * 提议的机械校验。
 *
 * 这里不判断「提议好不好」——那是出题环节和人的事。这里只挡四类废提议：
 *   · 指向的靶子不是 src/ 下的真实文件（没法改）
 *   · 指向受保护路径（tests/、krsi/、judge/、rsi/、eval/）——那是改尺子
 *   · 靶子不在可自动采纳的 D1 域（D2/D3 需人批，自动管线收不了）
 *   · 已经有同 id 的提议（重复）
 */
export function screen(p: Proposal): { ok: boolean; reason?: string; code?: string } {
  if (!p.id || !/^[a-z0-9][a-z0-9-]{2,40}$/.test(p.id)) return { ok: false, reason: 'id 必须是 kebab-case' };
  if (!p.title || p.title.length < 4) return { ok: false, reason: 'title 太短' };
  if (!p.gap || p.gap.length < 10) return { ok: false, reason: 'gap 说清楚缺什么（≥10 字）' };
  if (!Array.isArray(p.evidence) || p.evidence.length === 0) return { ok: false, reason: '必须给证据' };
  if (!p.targetFile || !p.targetFile.startsWith('src/')) return { ok: false, reason: 'targetFile 必须在 src/ 下' };
  const prot = PROTECTED_PATHS.find((prefix) => p.targetFile.startsWith(prefix));
  if (prot) return { ok: false, reason: `targetFile 不能在受保护路径 ${prot} 下` };
  if (!existsSync(path.join(SERVER, p.targetFile))) return { ok: false, reason: `targetFile 不存在：${p.targetFile}` };
  if (!isAdoptableTarget(p.targetFile)) {
    return { ok: false, reason: `targetFile 不在可自动采纳的 D1 域（仅 src/tools/、src/utils/）：${p.targetFile}` };
  }
  if (!p.observable || p.observable.length < 8) return { ok: false, reason: 'observable 说清楚「怎么看出修好了」' };
  if (!p.boundary || p.boundary.length < 4) return { ok: false, reason: 'boundary 说清楚这条不能碰什么' };
  if (p.gapType !== 'defect' && p.gapType !== 'capability') return { ok: false, reason: 'gapType 必须是 defect 或 capability' };
  // 判据感知：靶子已被某道 done 题的 allowed 覆盖时，必须先证明「现有断言没覆盖这个新输入」。
  // 否则模型会反复提名已经修好的缺陷（实测 code-check-column-defect 是假阳性）。
  const covered = coveringDoneTasks(p.targetFile);
  if (covered.length > 0) {
    const why = (p.notCoveredReason ?? '').trim();
    if (why.length < 10) {
      return {
        ok: false,
        code: 'DONE_TASK_COVERED',
        reason:
          `targetFile 已被已结题任务覆盖（${covered.map((t) => t.id).join('、')}）——` +
          '必须用 notCoveredReason 说明现有判据为什么没覆盖这个新输入（≥10 字），否则判为重复提名',
      };
    }
  }
  // defect 必须引用**具体行号**：这是「真的读过实现」与「凭想象编缺口」之间唯一可机械判定的差别。
  // 编出来的字段（error.matches）就是没读代码的产物，这一闸专治它。
  if (p.gapType === 'defect') {
    const hasLine = p.evidence.some((e) => /[:：]\s*\d{1,5}\b|\bline\s*\d{1,5}\b|第\s*\d{1,5}\s*行/i.test(String(e)));
    if (!hasLine) {
      return {
        ok: false,
        reason: 'defect 的 evidence 没有引用具体行号——判为「没读源码的臆测」。先用工具读实现，再写带行号的证据',
      };
    }
  }
  return { ok: true };
}

function existingIds(): Set<string> {
  const ids = new Set<string>();
  if (!existsSync(PROPOSALS)) return ids;
  for (const l of readFileSync(PROPOSALS, 'utf8').split('\n').filter(Boolean)) {
    try {
      ids.add((JSON.parse(l) as Proposal).id);
    } catch {
      /* 坏行忽略 */
    }
  }
  return ids;
}

/** 可改的源码文件清单（相对 server/）。不给清单它就会编路径 —— 上一轮它提的
 *  targetFile 是 src/agent/tool-planner.ts，这个文件根本不存在。 */
export function sourceFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string, depth: number): void => {
    if (depth > 3 || out.length > 120) return;
    let entries: import('node:fs').Dirent[] = [];
    try {
      entries = readdirSync(path.join(SERVER, dir), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue;
        walk(rel, depth + 1);
      } else if (e.name.endsWith('.ts') && !e.name.endsWith('.test.ts') && !e.name.endsWith('.d.ts')) {
        if (!isProtected(rel)) out.push(rel);
      }
    }
  };
  walk('src', 0);
  return out.slice(0, 120);
}

/** 已提过的提议，避免重复提名同一件事。 */
function propsDigest(): string {
  const ids = [...existingIds()];
  return ids.length ? ids.join('、') : '（还没有提过）';
}

function buildPrompt(tools: string[], digest: string, done: string, files: string[]): string {
  return buildProposePrompt(tools, digest, done, files, {
    backlog: backlogDigest(),
    props: propsDigest(),
    rejections: recentRejections(5),
    exemplars: recentExemplars(2),
  });
}


/**
 * 从模型输出里抠出那一个 JSON 对象。
 *
 * 不能用「第一个 { 到最后一个 }」——实测模型会先写一段话再给 JSON，
 * 那段话里往往也有花括号，区间切出来就不是合法 JSON 了。
 * 正确做法是**按括号平衡逐个尝试**：从每个 { 起点扫到配对的 }，再试解析。
 */
function balancedFrom(text: string, start: number): string | null {
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) {
        esc = false;
        continue;
      }
      if (ch === '\\') {
        esc = true;
        continue;
      }
      if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

function extractJson(text: string): Proposal | null {
  for (let i = text.indexOf('{'); i >= 0; i = text.indexOf('{', i + 1)) {
    const chunk = balancedFrom(text, i);
    if (!chunk) continue;
    try {
      const obj = JSON.parse(chunk) as Record<string, unknown>;
      if (typeof obj.id !== 'string' || obj.id === 'none') continue;
      if (typeof obj.gap !== 'string') continue;
      const rawType = typeof obj.gapType === 'string' ? (obj.gapType as string).toLowerCase() : '';
      const gapType: 'defect' | 'capability' =
        rawType === 'capability' ? 'capability' : rawType === 'defect' ? 'defect' : 'defect';
      return {
        id: String(obj.id),
        title: String(obj.title ?? ''),
        gap: String(obj.gap),
        evidence: Array.isArray(obj.evidence) ? obj.evidence.map((e) => String(e)) : [],
        targetFile: String(obj.targetFile ?? ''),
        observable: String(obj.observable ?? ''),
        boundary: String(obj.boundary ?? ''),
        notCoveredReason: typeof obj.notCoveredReason === 'string' ? obj.notCoveredReason : undefined,
        gapType,
      };
    } catch {
      /* 这不是那个 JSON，换下一个起点 */
    }
  }
  return null;
}

async function main(): Promise<void> {
  // 服务不在就自己起一个（复用循环那套生命周期管理：专用端口、沙箱根正确、
  // 用完即停）。这样这个脚本既能单独跑，也能被循环调用。
  let base = BASE;
  let stop: (() => void) | null = null;
  const reachable = await new Promise<boolean>((resolve) => {
    const req = http.request(
      { hostname: '127.0.0.1', port: Number(new URL(BASE).port || 80), path: '/api/health', method: 'GET', timeout: 1500 },
      (res) => {
        res.resume();
        resolve((res.statusCode ?? 0) === 200);
      },
    );
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(false));
    req.end();
  });
  if (!reachable) {
    const { startLoopService } = await import('./loop-service.js');
    const svc = await startLoopService();
    base = svc.base;
    stop = svc.stop;
  }

  let tools: string[] = [];
  try {
    const raw = await request('GET', '/api/v1/tools', base);
    const list = (JSON.parse(raw) as { tools?: { name?: string }[] }).tools ?? [];
    tools = list.map((t) => String(t.name));
  } catch {
    tools = ['（工具清单取不到）'];
  }

  // 只把 D1 叶子能力列给模型：D2/D3 需人批、自动管线采纳不了，列出来只会诱导它白提。
  const message = buildPrompt(
    tools,
    failureDigest(),
    doneTasks(),
    sourceFiles().filter(isAdoptableTarget),
  );
  if (message.length > 32000) {
    throw new Error(`PROPOSE_PROMPT_TOO_BIG length=${message.length} hard=32000`);
  }
  console.log(`PROMPT_LENGTH=${message.length} target=28000 hard=32000`);
  console.log(`▶ 请 Agent 提名缺口（模型 ${MODEL}）…`);

  const body = {
    provider: 'custom',
    model: MODEL,
    customBaseUrl: process.env.RSI_BASE_URL ?? process.env.TRIAL_BASE_URL ?? '',
    apiKey: getNextKey(),
    channelMode: 'native',
    maxTokens: Number(process.env.RSI_PROPOSE_MAX_TOKENS ?? 120000),
    // 6 次不够：要求它先读源码后，实测 6 次会全花在读文件上、被截断在半句话里。
    // 12 次能覆盖「读 1 个靶子 + 查 1 个类型 + 作答」，且不会多花钱（读完就停）。
    maxIterations: 12,
    temperature: 0.2,
    message,
  };

  const sse = await new Promise<string>((resolve, reject) => {
    const url = new URL('/api/v1/agent/stream', base);
    const data = JSON.stringify(body);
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
        res.on('end', () => resolve(buf));
      },
    );
    req.on('error', reject);
    req.setTimeout(300_000, () => req.destroy(new Error('timeout')));
    req.write(data);
    req.end();
  });

  let text = '';
  for (const line of sse.split('\n')) {
    if (!line.startsWith('data: ')) continue;
    try {
      const j = JSON.parse(line.slice(6)) as { text?: string };
      if (j.text) text += j.text;
    } catch {
      /* 非 JSON 行 */
    }
  }
  // 存原文：空输出时必须能看到「到底发生了什么」（上游空响应？被拦了？还是它真的什么都没说）。
  try {
    mkdirSync(path.join(ROOT, '.self-upgrade', 'loop'), { recursive: true });
    writeFileSync(path.join(ROOT, '.self-upgrade', 'loop', 'propose-sse.txt'), sse, 'utf8');
  } catch {
    /* 取不到就算了 */
  }

  const proposal = extractJson(text);
  if (!proposal) {
    console.log('  ✗ 它没给出可解析的提议（或选择「想不出来」）');
    console.log(`  原始输出末尾：${text.slice(-300).replace(/\n/g, ' ')}`);
    console.log(formatResult({ status: 'no-proposal' }));
    stop?.();
    return;
  }

  const v = screen(proposal);
  if (!v.ok) {
    console.log(`  ✗ 提议被机械筛掉：${v.reason}`);
    console.log(`     ${JSON.stringify(proposal, null, 2)}`);
    const code = v.code ?? 'SCREEN_REJECTED';
    // 落进错题本：下一轮原样回灌「你上次因为什么被拒」，否则它会一直重复同一种错法。
    appendRejection({
      id: String(proposal.id ?? 'unknown'),
      stage: 'propose',
      code,
      detail: `${v.reason ?? ''}｜原文：${JSON.stringify({ evidence: proposal.evidence, observable: proposal.observable, targetFile: proposal.targetFile, notCoveredReason: proposal.notCoveredReason }).slice(0, 240)}`,
      fix:
        code === 'DONE_TASK_COVERED'
          ? '换一个未被 done 题 allowed 覆盖的 D1 靶子；确实同一文件有判据未覆盖的新输入时，写 notCoveredReason 指出缺口与现有 it 标题的差别'
          : '按拒绝理由修正后重提：defect 必须先在源码里定位到出错行，evidence 带行号；要新增字段就改标 capability',
    });
    console.log(formatResult({ status: 'rejected', reason: v.reason, targetFile: proposal.targetFile, id: proposal.id }));
    stop?.();
    return;
  }
  if (existingIds().has(proposal.id)) {
    console.log(`  ✗ 提议 id 已存在：${proposal.id}`);
    console.log(formatResult({ status: 'duplicate', id: proposal.id }));
    stop?.();
    return;
  }

  mkdirSync(path.dirname(PROPOSALS), { recursive: true });
  appendFileSync(
    PROPOSALS,
    `${JSON.stringify({ ...proposal, proposedAt: new Date().toISOString(), source: 'agent' })}\n`,
  );
  console.log(`    gapType=${proposal.gapType}${proposal.gapType === 'capability' ? '（走 implement-first 管线）' : ''}`);
  console.log(`  ✔ 提议已记入 ${path.relative(ROOT, PROPOSALS)}`);
  console.log(`    ${proposal.id}｜${proposal.title}`);
  console.log(`    靶子 ${proposal.targetFile}｜可观察 ${proposal.observable}`);
  console.log('    下一步：由出题环节把提议转成规格与判据（author-task.ts），判据仍需外置。');
  console.log(formatResult({ status: 'accepted', id: proposal.id, targetFile: proposal.targetFile }));
  void arg;
  stop?.();
}

// 入口守卫：允许测试 import isAdoptableTarget() 做单元验证，不触发整轮实跑（会起服务 + 真调模型）。
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e: unknown) => {
    console.error(`FATAL: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
