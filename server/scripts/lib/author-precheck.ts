/**
 * 出题前置机械筛（纯函数 + 磁盘事实收集；R149-B2 自 author-task.ts 抽出；函数体零改写）。
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { checkDomain } from '../../src/services/rsi/change-domain.js';

const SERVER = process.cwd();
const OUT_DIR = path.join(SERVER, 'candidates');

/**
 * 出题前置机械筛（纯函数，便于自证）。
 *
 * 实测吃过亏：提议池 append-only，六条提议里有一条已完成、两条靶子落在
 * 需人批的域、一条靶子根本不存在。出题器不加筛就逐条调模型，
 * 每条几十秒，白烧一轮；产出的候选最后还会被 A4 域闸拒掉。
 * 这些判断全都不需要模型 —— 必须在 askAuthor 之前做完。
 */
export interface AuthorPrecheckInput {
  id: string;
  targetFile: string;
  doneIds: readonly string[];
  archived: boolean;
  targetExists: boolean;
}
/** 收集磁盘事实（主流程用），返回纯函数要吃的输入。 */
export function collectPrecheck(p: { id: string; targetFile: string }): AuthorPrecheckInput {
  let doneIds: string[] = [];
  try {
    const j = JSON.parse(readFileSync(path.join(SERVER, 'self-upgrade', 'tasks.json'), 'utf8')) as {
      tasks?: Array<{ id?: string; status?: string }>;
    };
    doneIds = (j.tasks ?? []).filter((t) => t.status === 'done').map((t) => t.id ?? '');
  } catch {
    /* 读不到就不挡，交给后面的闸 */
  }
  return {
    id: p.id,
    targetFile: p.targetFile,
    doneIds,
    archived: existsSync(path.join(OUT_DIR, 'archive', `${p.id}.spec.json`)),
    targetExists: existsSync(path.join(SERVER, p.targetFile)),
  };
}

export function authorPrecheck(input: AuthorPrecheckInput): { ok: boolean; reason: string } {
  if (input.doneIds.includes(input.id)) {
    return { ok: false, reason: '已完成（tasks.json status=done），不重复出题' };
  }
  if (input.archived) {
    return { ok: false, reason: '候选已归档，不重复出题' };
  }
  if (!input.targetExists) {
    return { ok: false, reason: `靶子不存在：${input.targetFile}` };
  }
  const domain = checkDomain({ files: [input.targetFile], trigger: 'schedule', humanApproved: false });
  if (!domain.ok) {
    return { ok: false, reason: `域不允许自动出题（${domain.domain}）：${domain.reasons.join('；')}` };
  }
  return { ok: true, reason: `可自动出题（${domain.domain}）` };
}
