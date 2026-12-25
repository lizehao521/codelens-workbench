/**
 * change-forms 闸的纯函数断言（R12-1 · F5/F6/F7）。
 *
 * 与 CLI 分开的理由：判定必须能被夹具直接喂文本验证；CLI 那层要读盘、spawn、退出码，
 * 混在一起就没法在不碰磁盘的情况下证明它能红。本模块**无副作用**：不读 fs、不 spawn、
 * 不 console、不 process.exit，所有输入都是字符串/数组，输出是数据。
 *
 * 口径（踩过的坑写在这里）：
 *   1. **范围按变更单 id 切片，不按数字轮号比较。** 日志存在两套轮号（治理轮 R30–R53
 *      与 v4 文档面轮 R10），数字比较会把 62 张历史单误判成新增单（check-value V2 同款事故）。
 *   2. **F5 三类模式只做静态命中。** sha / tag / 路径正则匹配；rev-parse 命中与快照路径
 *      存在性属运行时校验，留待后续单，本模块不调 git。
 *   3. **F7 只做符号文本命中。** 解析 src 导出符号（declaration + `export {}` 块），
 *      测试文本出现该符号名即命中；顺序与先红后绿不可回放，F7 只出 WARN 读数。
 */

/** F5 回滚点占位黑名单（登记式扩充；同义词绕过由后续评审补词表）。 */
export const ROLLBACK_BLACKLIST = ['无', '后补', '待定', '后面再说', '后续再说', '暂无', '待补', 'n/a'];

/** F5 三类回滚点模式：commit sha / tag（v2.87.0）/ 仓内相对路径。 */
const ROLLBACK_CLASS = [
  ['sha', /\b[0-9a-f]{7,40}\b/],
  ['tag', /\bv?\d+\.\d+\.\d+(?:[-._][\w]+)*\b/],
  ['路径', /^[\w.-]+\/[\w./-]+$/],
];

/** F6 重构停止条件占位词表（登记式硬编码，不自动调阈值）。 */
export const PLACEHOLDERS = ['待定', '视情况', '等等', '尽量', '后面再说'];

/** 从变更单行解析 id（兼容 `R12-C1` 与 `R12-1` 两种写法），归一为大写。 */
export function ticketIdOf(line) {
  return (/^[-*]\s*\**(R\d+-C?\d+)/.exec(line)?.[1] ?? '').toUpperCase();
}

/** 解析日志行数组为变更单清单：`[{ l, i(1-based), id }]`。表格行（`| R1-C1 |`）不算。 */
export function extractTickets(lines) {
  return lines
    .map((l, i) => ({ l, i: i + 1, id: ticketIdOf(l) }))
    .filter((t) => t.id);
}

/** 解析日志文本里的 `<!-- change-forms: since=<id> -->` 声明；未声明返回空串。 */
export function parseSinceId(logText) {
  const m = /<!--\s*change-forms:\s*since=([^\s]+)\s*-->/.exec(logText);
  return m ? m[1].trim() : '';
}

/**
 * 按 since 起点单切片范围。
 * @returns {{ declared: boolean, at: number, list: Array<{l,i,id}> }}
 *  `declared=false` 表示日志未声明 since；`at=-1` 表示声明的起点单不在日志里（反假绿：0 张就说 0 张）。
 */
export function resolveScope(allTickets, sinceId) {
  if (!sinceId) return { declared: false, at: -1, list: [] };
  const at = allTickets.findIndex((t) => t.id === sinceId.toUpperCase());
  return { declared: true, at, list: at < 0 ? [] : allTickets.slice(at) };
}

/** 取行内 `字段=值`：值到 `；;｜` 或换行为止，去首尾空白；缺字段返回空串。取**首条**匹配。 */
export function fieldValue(line, key) {
  return new RegExp(`${key}\\s*[=＝]\\s*([^；;｜\\n]+)`).exec(line)?.[1]?.trim() ?? '';
}

/**
 * 取行内 `字段=值` 的**最后一次**出现（matchAll 取末条）。
 *
 * 选型理由（实测踩坑，非理论）：变更单正文常自指本闸口径（「本单必含 `回滚点=` 字段…」），
 * 首条匹配会把这句散文当字段值 → 两种错误：①正文自指提及就假红；②更糟的是正文先写合规值、
 * 真字段后写 `回滚点=无`，首条会拿合规值 PASS —— 可伪造的假绿。字段登记位在行尾，取末条即
 * 让正文自指不污染真字段，同时封死「先合规后伪造」。F6 的 `目标度量=`/`停止条件=` 沿用首条
 * （正文不会自指这两个字段名）；若后续出现同款自指，再按本函数口径切换。
 */
export function fieldValueLast(line, key) {
  const re = new RegExp(`${key}\\s*[=＝]\\s*([^；;｜\\n]+)`, 'g');
  const matches = [...line.matchAll(re)];
  if (!matches.length) return '';
  return matches[matches.length - 1][1].trim();
}

/** 变更单类型段（`｜` 分隔的第二段）；缺分隔符时取整行。 */
function typeSegment(line) {
  return line.split('｜')[1] ?? line;
}

/** 是否类型=重构 的单（类型段含「重构」，兼容 `R34-C4（精炼）` 括号写法）。 */
export function isRefactorTicket(line) {
  return /重构/.test(typeSegment(line)) || /[（(]重构[)）]/.test(line);
}

/** 回滚点值命中哪一类模式；都不命中返回空串。 */
function rollbackClass(val) {
  return ROLLBACK_CLASS.find(([, re]) => re.test(val))?.[0] ?? '';
}

/** F5 判定：返回范围内不合规的变更单子集（缺字段 / 占位黑名单 / 三类模式不命中）。 */
export function evaluateRollback(list) {
  return list.filter((t) => {
    const val = fieldValueLast(t.l, '回滚点');
    if (!val) return true;
    if (ROLLBACK_BLACKLIST.includes(val.toLowerCase())) return true;
    return !rollbackClass(val);
  });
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
