/**
 * change-forms 闸的纯函数断言（R12-1 · F5/F6/F7；R12-6 扩 F3 口径）。
 *
 * 与 CLI 分开的理由：判定必须能被夹具直接喂文本验证；CLI 那层要读盘、spawn、退出码，
 * 混在一起就没法在不碰磁盘的情况下证明它能红。本模块**无副作用**：不读 fs、不 spawn、
 * 不 console、不 process.exit，所有输入都是字符串/数组，输出是数据；路径存在性由 CLI
 * 用 `exists` 谓词注入（纯函数不直接碰 fs）。
 *
 * 口径（踩过的坑写在这里）：
 *   1. **范围按变更单 id 切片，不按数字轮号比较。** 日志存在两套轮号（治理轮 R30–R53
 *      与 v4 文档面轮 R10），数字比较会把 62 张历史单误判成新增单（check-value V2 同款事故）。
 *   2. **F5 整值锚定匹配。** 值必须整值命中 tag / sha / `commit:` / `snapshot:` 四类之一，
 *      不做子串 test；值区间内再出现 `回滚点` 键名即 FAIL（堵行尾补备注）。
 *   3. **F7 只做符号文本命中。** 解析 src 导出符号（declaration + `export {}` 块），
 *      测试文本出现该符号名即命中；顺序与先红后绿不可回放，F7 只出 WARN 读数。
 */
import { normalizeTicketId, parseTicketId, parseTicketIdRaw } from './value-facts.mjs';

/** F5 回滚点占位黑名单（登记式扩充；整值校验已覆盖占位词，此表用于快速 FAIL 与文案）。 */
export const ROLLBACK_BLACKLIST = ['无', '后补', '待定', '后面再说', '后续再说', '暂无', '待补', 'n/a'];

/** F5 回滚点整值判据（`^…$` 锚定，禁止子串 test）。 */
// 预发布只许 `-` + 字母开头（`v2.88.0-rc1`）；`v2.88.0.1` 四段号必须判 FAIL（R13 · D2-H3）。
export const ROLLBACK_TAG_RE = /^v?\d+\.\d+\.\d+(?:-[A-Za-z][\w.-]*)?$/;
export const ROLLBACK_SHA_RE = /^[0-9a-f]{7,40}$/;
export const ROLLBACK_COMMIT_RE = /^commit:[0-9a-f]{7,40}$/;
// `snapshot:` 体禁绝对路径与 `..` 段穿越（R13 · D2-H4：只靠 exists 谓词等于把闸交给文件系统）。
export const ROLLBACK_SNAPSHOT_RE = /^snapshot:(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[\w.\/-]+$/;

/** F6 重构停止条件占位词表（登记式硬编码，不自动调阈值）。 */
export const PLACEHOLDERS = ['待定', '视情况', '等等', '尽量', '后面再说'];

/** 解析日志行数组为变更单清单：`[{ l, i(1-based), id }]`。表格行（`| R1-C1 |`）不算。 */
export function extractTickets(lines) {
  return lines
    .map((l, i) => ({ l, i: i + 1, id: parseTicketId(l), raw: parseTicketIdRaw(l) }))
    .filter((t) => t.id);
}

/** 解析日志文本里的 `<!-- change-forms: since=<id> -->` 声明；未声明返回空串。 */
export function parseSinceId(logText) {
  const m = /<!--\s*change-forms:\s*since=([^\s]+)\s*-->/.exec(logText);
  return m ? m[1].trim() : '';
}

/** 从 base diff 文本的新增行（`+` 前缀，排除 `+++` 头）提取变更单 id 集合。 */
export function ticketIdsFromAddedLines(diffText) {
  const ids = new Set();
  for (const ln of String(diffText ?? '').split('\n')) {
    if (!ln.startsWith('+') || ln.startsWith('+++')) continue;
    const id = parseTicketId(ln.slice(1));
    if (id) ids.add(id);
  }
  return ids;
}

/**
 * 按 since 起点单切片范围。
 * @returns {{ declared: boolean, at: number, list: Array<{l,i,id}> }}
 *  `declared=false` 表示日志未声明 since；`at=-1` 表示声明的起点单不在日志里（反假绿：0 张就说 0 张）。
 */
export function resolveScope(allTickets, sinceId) {
  if (!sinceId) return { declared: false, at: -1, list: [] };
  const target = normalizeTicketId(sinceId);
  const at = allTickets.findIndex((t) => t.id === target);
  return { declared: true, at, list: at < 0 ? [] : allTickets.slice(at) };
}

/** 取行内 `字段=值`：值到 `；;｜` 或换行为止，去首尾空白；缺字段返回空串。取**首条**匹配。 */
export function fieldValue(line, key) {
  return new RegExp(`${key}\\s*[=＝]\\s*([^；;｜\\n]+)`).exec(line)?.[1]?.trim() ?? '';
}

/** 变更单类型段（`｜` 分隔的第二段）；缺分隔符时取整行。 */
function typeSegment(line) {
  return line.split('｜')[1] ?? line;
}

/** 是否类型=重构 的单（类型段含「重构」，兼容 `R34-C4（精炼）` 括号写法）。 */
export function isRefactorTicket(line) {
  return /重构/.test(typeSegment(line)) || /[（(]重构[)）]/.test(line);
}

/** 已知后续字段键（F5 取值区间截断用；避免把正文散文整段吃进值）。 */
const FOLLOWUP_KEYS = ['判据', '闸门', '账本', '目标度量', '停止条件', '回滚方式'];

/**
 * 提取回滚点值。字段区取第一个 `回滚点=`（不 matchAll 取末条）：优先 `；回滚点=`
 * 这种字段列表位置；找不到再兜底行首出现。值区间截到下一个已知字段键或行尾。
 * @returns {{ val: string, repeatedKey: boolean }} repeatedKey=true 表示值内再次出现键名。
 */
export function extractRollback(line) {
  const fieldRe = /[；;]\s*回滚点\s*[=＝]\s*/g;
  let m = fieldRe.exec(line);
  if (!m) m = /回滚点\s*[=＝]\s*/.exec(line);
  if (!m) return { val: '', repeatedKey: false };
  const start = m.index + m[0].length;
  let end = line.length;
  for (const k of FOLLOWUP_KEYS) {
    const km = new RegExp(`[；;｜]\\s*${k}\\s*[=＝]`).exec(line.slice(start));
    if (km) end = Math.min(end, start + km.index);
  }
  const raw = line.slice(start, end).trim().replace(/[；;]$/, '').trim();
  // R13-复评：**不再剥离括号备注**。剥离会让 `v2.88.0（备注中文）` 通过整值匹配，
  // 等于"理由挤进值里"仍算合规；理由必须写在旁边字段（下一段 `；<键>=`）。
  return { val: raw, repeatedKey: /回滚点/.test(raw) };
}

/**
 * 非 ASCII（含中文）值判据：R13-复评把"占位词表兜底"换成**结构式一刀切**。
 * 回滚点值只允许 ASCII 的 tag / sha / commit: / snapshot: —— 任何中文（含全角标点）
 * 一律 FAIL，理由请写旁边字段 `；备注=`。
 */
export const NON_ASCII_RE = /[^\x20-\x7E]/;

/** 整值命中哪一类；不命中返回空串。 */
export function classifyRollback(val) {
  if (NON_ASCII_RE.test(val)) return ''; // 含非 ASCII 直接不命中（不给"清洗后残余"留缝）
  if (ROLLBACK_TAG_RE.test(val)) return 'tag';
  if (ROLLBACK_SHA_RE.test(val)) return 'sha';
  if (ROLLBACK_COMMIT_RE.test(val)) return 'commit';
  if (ROLLBACK_SNAPSHOT_RE.test(val)) return 'snapshot';
  return '';
}

/**
 * F5 判定：返回范围内不合规的变更单子集（缺字段 / 占位黑名单 / 二次键名 / 整值不命中 /
 * snapshot 路径不存在）。`exists` 由 CLI 注入做仓内路径存在性校验。
 */
export function evaluateRollback(list, exists = () => true) {
  return list.filter((t) => rollbackReason(t.l, exists) !== '');
}

/**
 * F5 单张判定：返回不合规理由（'' = 合规）。判定顺序＝结构式优先：
 * 缺字段 → 含中文/非 ASCII → 二次键名 → 黑名单兜底 → 整值未命中四类 → snapshot 路径不存在。
 */
export function rollbackReason(line, exists = () => true) {
  const { val, repeatedKey } = extractRollback(line);
  if (!val) return '回滚点字段缺失或空值';
  if (NON_ASCII_RE.test(val)) return '含中文/非 ASCII（值只允许 tag/sha/commit:/snapshot: 形态，理由请写旁边字段）';
  if (repeatedKey) return '值内二次出现键名（把备注挤进值里）';
  if (ROLLBACK_BLACKLIST.includes(val.toLowerCase())) return '占位词兜底命中';
  const cls = classifyRollback(val);
  if (!cls) return '整值未命中 tag/sha/commit:/snapshot: 四类';
  if (cls === 'snapshot' && !exists(val.slice('snapshot:'.length))) return 'snapshot 路径在仓内不存在';
  return '';
}

/**
 * F6 判定：返回重构单子集与其中不合规子集（缺 `目标度量=`/`停止条件=`，或命中占位词）。
 * @returns {{ refactors: Array, bad: Array }}
 */
export function evaluateRefactor(list) {
  const refactors = list.filter((t) => isRefactorTicket(t.l));
  const bad = refactors.filter((t) => {
    const metric = fieldValue(t.l, '目标度量');
    const stop = fieldValue(t.l, '停止条件');
    if (!metric || !stop) return true;
    return PLACEHOLDERS.some((w) => metric.includes(w) || stop.includes(w));
  });
  return { refactors, bad };
}

/** 三问齐备：单行含 判据=/闸门=/账本=。 */
export function hasThreeQuestions(t) {
  return /判据\s*[=＝]/.test(t.l) && /闸门\s*[=＝]/.test(t.l) && /账本\s*[=＝]/.test(t.l);
}

/** 从 src 文本解析导出符号集合：`export const/let/var/function/class/async function X` 与 `export { X, Y }` 块。 */
export function extractExportSymbols(srcText) {
  const symbols = new Set();
  const declRe = /export\s+(?:const|let|var|function|class|async function)\s+([A-Za-z_$][\w$]*)/g;
  let m;
  while ((m = declRe.exec(srcText))) symbols.add(m[1]);
  const block = /export\s*\{([^}]+)\}/.exec(srcText);
  if (block) {
    for (const s of block[1].split(',')) {
      const n = s.trim().split(/\s+as\s+/).pop().trim();
      if (/^[A-Za-z_$][\w$]*$/.test(n)) symbols.add(n);
    }
  }
  return symbols;
}

/** 测试文本是否命中任一改动符号（import 名或调用名，子串匹配）。 */
export function testHitsSymbol(testText, symbols) {
  for (const s of symbols) {
    if (testText.includes(s)) return true;
  }
  return false;
}
