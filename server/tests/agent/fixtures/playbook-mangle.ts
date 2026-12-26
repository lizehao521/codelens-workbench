/**
 * B-1 坏手册夹具：把「删块 / 清 bullet / 写临时仓」的构造逻辑从测试断言里抽出来，
 * 避免测试文件被夹具实现撑过 300 行棘轮上限。
 */
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(here, '..', '..', '..', '..');
export const realPlaybook = path.join(repoRoot, 'docs/agent/CODELENS-EVOLUTION-PLAYBOOK-v4.md');
export const REL = path.join('docs', 'agent', 'CODELENS-EVOLUTION-PLAYBOOK-v4.md');

/** 要删的块：§0.5 三问 / §13.1 三指标 / 五道硬闸 / 变更单字段清单。 */
export type PlaybookBlock = 'section05' | 'section131' | 'gates' | 'fields';

/** 临时仓夹具：直接写入指定正文（坏文件变体）。 */
export function fixtureFromText(text: string): { dir: string; rel: string } {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'playbook-b1-'));
  mkdirSync(path.join(dir, 'docs', 'agent'), { recursive: true });
  writeFileSync(path.join(dir, REL), text);
  return { dir, rel: REL };
}

/** 删除某个标题到下一个标题 / 分隔线之间的整块（保留标题之外的内容）。 */
function stripHeadingBlock(text: string, headingRe: RegExp): string {
  const out: string[] = [];
  let inBlock = false;
  for (const l of text.split(/\r?\n/)) {
    if (headingRe.test(l)) { inBlock = true; continue; }
    if (inBlock) {
      if (/^##\s/.test(l) || /^---\s*$/.test(l)) { inBlock = false; out.push(l); }
      continue;
    }
    out.push(l);
  }
  return out.join('\n');
}

/** 删除「五道硬闸」后的 bullet（标题行保留，闸条目清空）。 */
function stripGates(text: string): string {
  const out: string[] = [];
  let inGates = false;
  for (const l of text.split(/\r?\n/)) {
    if (/^\*\*五道硬闸/.test(l)) { inGates = true; out.push(l); continue; }
    if (inGates) {
      if (/^##\s/.test(l) || l.startsWith('**预算**') || l.startsWith('**口径**')) { inGates = false; out.push(l); continue; }
      if (/^-\s/.test(l)) continue;
    }
    out.push(l);
  }
  return out.join('\n');
}

/** 删除变更单围栏内的字段 bullet（围栏与首行模板保留）。 */
function stripTicket(text: string): string {
  const out: string[] = [];
  let idxLine = false;
  let inFence = false;
  for (const l of text.split(/\r?\n/)) {
    if (l.includes('变更单（唯一工作单元）')) idxLine = true;
    if (idxLine && l.trim() === '```') { inFence = !inFence; out.push(l); continue; }
    if (inFence && /^-\s/.test(l)) continue;
    out.push(l);
  }
  return out.join('\n');
}

/** 按块名构造坏手册：删对应块，其余内容（含文首 meta）原样保留。 */
export function manglePlaybook(text: string, remove: PlaybookBlock): string {
  switch (remove) {
    case 'section05': return stripHeadingBlock(text, /^##\s+0\.5\b/);
    case 'section131': return stripHeadingBlock(text, /^###\s+§?13\.1\b/);
    case 'gates': return stripGates(text);
    case 'fields': return stripTicket(text);
  }
}

/**
 * D2-H1 假行占位夹具：标题 / 加粗特征名 / bullet 标记**全部保留**，只把正文换成 `（略）`。
 * 这是「结构还在、内容没了」的形态——旧判据（数条数）会判健康，新判据必须判 sections-missing。
 */
export function placeholderPlaybook(text: string, only?: PlaybookBlock): string {
  const out: string[] = [];
  let in015 = false;
  let in131 = false;
  let inGates = false;
  let inFence = false;
  let idxLine = false;
  const hit = (k: PlaybookBlock): boolean => !only || only === k;
  for (const l of text.split(/\r?\n/)) {
    if (/^##\s/.test(l)) { in015 = /^##\s+0\.5\b/.test(l); in131 = false; inGates = false; }
    if (/^###\s+§?13\.1\b/.test(l)) in131 = true;
    if (/^\*\*五道硬闸/.test(l)) inGates = true;
    if (inGates && (/^##\s/.test(l) || l.startsWith('**预算**') || l.startsWith('**口径**'))) inGates = false;
    if (l.includes('变更单（唯一工作单元）')) idxLine = true;
    if (idxLine && l.trim() === '```') { inFence = !inFence; out.push(l); continue; }
    const inTable = (in015 && hit('section05')) || (in131 && hit('section131'));
    if (inTable && /^\|\s*\*\*/.test(l)) { out.push(`${l.split('|')[1]}| （略） |`); continue; }
    if (inGates && hit('gates') && /^-\s/.test(l)) { out.push('- （略）'); continue; }
    if (inFence && hit('fields') && /^-\s/.test(l)) { out.push('- （略）'); continue; }
    out.push(l);
  }
  return out.join('\n');
}
