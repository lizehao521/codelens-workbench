/**
 * check:value 复用的纯事实解析（R12-2）：类型枚举加载、变更单类型归一、日志条目解析、三查指针解析。
 * 不读盘结果以外的状态、不 process.exit；返回数据给闸脚本编排。
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const FALLBACK_TYPES = ['修复', '精炼', '增强', '重构', '新功能', '接线', '文档', '治理'];
export const POINTER_KEYS = ['source_doc', 'evidence_doc', 'source_path', 'evidence_path', 'pointer'];
export const LINE_KEYS = ['source_line', 'line', 'evidence_line'];

/**
 * 变更单 id 口径（全仓唯一一份；check-change-forms / change-forms-asserts / check-value 共用，
 * 不许各写一份正则）。两种写法等价：`R12-1` ≡ `R12-C1`，归一为大写带 C 形式。
 */
export const TICKET_ID_RE = /^R\d+(?:-C?\d+)?$/i;

/** 归一 id：`r12-1` / `R12-C1` → `R12-C1`；不匹配返回空串。 */
export function normalizeTicketId(raw) {
  const m = /^\s*R(\d+)(?:-C(\d+)|-(\d+))?/i.exec(String(raw ?? ''));
  if (!m) return '';
  const seq = m[2] ?? m[3];
  return `R${m[1]}${seq ? `-C${seq}` : ''}`;
}

/** 从 bullet 行首提取变更单 id（兼容 `R12-C1` / `R12-1` / 加粗写法），归一大写；无则空串。 */
export function parseTicketId(line) {
  const m = /^[-*]\s*\**\s*R(\d+)(?:-C(\d+)|-(\d+))/.exec(String(line ?? ''));
  return m ? normalizeTicketId(`R${m[1]}-C${m[2] ?? m[3] ?? ''}`) : '';
}

/** 提取原始写法（不做 `-1`→`-C1` 归一），用于闸读数展示；无则空串。 */
export function parseTicketIdRaw(line) {
  const m = /^[-*]\s*\**\s*(R\d+(?:-C?\d+)?)/i.exec(String(line ?? ''));
  return m ? m[1].toUpperCase() : '';
}

/** 类型词归一：去掉 `（…）/(…)` 注释与 `+接线` 后缀，只取主类型。 */
export function normalizeType(raw) {
  return String(raw ?? '')
    .replace(/\*/g, '')
    .replace(/（.*$/, '')
    .replace(/\(.*$/, '')
    .split(/[+/／]/)[0]
    .trim();
}

/** 读枚举清单；缺文件/坏 JSON 回退兜底表并标注未加载。 */
export function loadTypeEnum(root, enumFile) {
  let types = FALLBACK_TYPES;
  let loaded = false;
  if (existsSync(path.join(root, enumFile))) {
    try {
      const m = JSON.parse(readFileSync(path.join(root, enumFile), 'utf8'));
      if (Array.isArray(m.all) && m.all.length) {
        types = m.all;
        loaded = true;
      }
    } catch {
      types = FALLBACK_TYPES;
    }
  }
  return { types, loaded };
}

/** 解析日志 bullet 变更单（表格行属治理轮历史台账，不在 scope）。返回 [{id,type,line}]。 */
export function parseLogTickets(text) {
  const out = [];
  String(text ?? '').split('\n').forEach((line, i) => {
    const bullet = /^[-*]\s*\**\s*R\d+(?:-C?\d+)?[｜|]\s*([^｜|]*?)\s*[｜|]/.exec(line);
    if (!bullet) return;
    out.push({ id: parseTicketId(line), type: normalizeType(bullet[1]), line: i });
  });
  return out;
}

/** 解析三查指针：返回 { problems, withPointer }。文件存在可读 + 行号不越界。 */
export function resolvePointers(entries, root) {
  const problems = [];
  let withPointer = 0;
  entries.forEach((e) => {
    const docKey = POINTER_KEYS.find((k) => typeof e[k] === 'string' && e[k].trim());
    if (!docKey) return;
    withPointer += 1;
    const rel = e[docKey].trim();
    const abs = path.join(root, rel);
    if (!existsSync(abs)) {
      problems.push(`${e.id}: 指针文件不存在 ${rel}`);
      return;
    }
    let content;
    try {
      content = readFileSync(abs, 'utf8');
    } catch (err) {
      problems.push(`${e.id}: 指针文件读不到 ${rel} — ${err.message}`);
      return;
    }
    const lineKey = LINE_KEYS.find((k) => e[k] !== undefined && e[k] !== null && e[k] !== '');
    if (lineKey) {
      const n = Number(e[lineKey]);
      const total = content.split('\n').length;
      if (!Number.isFinite(n) || n < 1 || n > total)
        problems.push(`${e.id}: 行号 ${e[lineKey]} 超出文件 ${rel} 实际行数 ${total}`);
    }
  });
  return { problems, withPointer };
}
