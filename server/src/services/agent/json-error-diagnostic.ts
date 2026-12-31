/**
 * T-12 参数 JSON 精确定位诊断（纯函数）。
 * Node 新版部分 Unexpected token 不附 position，故用
 * 「position / line+column / 引号外 token 定位（含残缺字面量回溯）」三级解析，自行算 1-based 行列号。
 */
export interface JsonErrorDiagnostic {
  position: number;
  line: number;
  column: number;
  snippet: string;
  hint: string;
}

function escapeCtl(s: string): string {
  return s.replace(/[\x00-\x1f\x7f]/g, (ch) => {
    if (ch === '\n') return '\\n';
    if (ch === '\r') return '\\r';
    if (ch === '\t') return '\\t';
    return `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`;
  });
}

/** 在双引号字符串之外找 token 首个出现位置，避免把 "user" 里的 u 误当 undefined 的 u。 */
function findOutsideStrings(raw: string, tok: string): number {
  let inStr = false, esc = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (raw.startsWith(tok, i)) return i;
  }
  return -1;
}

function resolvePosition(raw: string, msg: string): number {
  const mPos = /position\s+(\d+)/i.exec(msg);
  if (mPos) return Math.min(raw.length, Math.max(0, Number(mPos[1])));
  const mLC = /line\s+(\d+)\s+column\s+(\d+)/i.exec(msg);
  if (mLC) {
    const lines = raw.split('\n');
    const ln = Number(mLC[1]);
    if (ln >= 1 && ln <= lines.length) {
      const off = lines.slice(0, ln - 1).reduce((acc, l) => acc + l.length + 1, 0);
      return Math.min(raw.length, off + Number(mLC[2]) - 1);
    }
  }
  const mTok = /Unexpected token\s+'([\s\S])'/.exec(msg) ?? /Unexpected token\s+([^\s',])/.exec(msg);
  if (mTok?.[1]) {
    const tok = mTok[1];
    let idx = findOutsideStrings(raw, tok);
    if (idx < 0) idx = raw.indexOf(tok);
    if (idx < 0) idx = raw.trimEnd().length;
    // 残缺字面量（如 "a": tru} 报 Unexpected token '}'）：回溯指向字面量起点而非后面的括号/逗号
    if (/[,}\]]/.test(tok) || idx >= raw.length) {
      const before = raw.slice(0, idx).trimEnd();
      const mWord = /([A-Za-z]+)$/.exec(before);
      if (mWord && !['true', 'false', 'null'].includes(mWord[1]!)) {
        const head = before.slice(0, before.length - mWord[1]!.length).trimEnd();
        if (head === '' || /[:[,]$/.test(head)) return before.length - mWord[1]!.length;
      }
    }
    return idx;
  }
  return raw.trimEnd().length;
}

function scanStructure(raw: string) {
  const stack: string[] = [];
  let inStr = false, escaped = false;
  for (const ch of raw) {
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{' || ch === '[') stack.push(ch);
    else if (ch === '}' || ch === ']') {
      const top = stack[stack.length - 1];
      if ((ch === '}' && top === '{') || (ch === ']' && top === '[')) stack.pop();
    }
  }
  return { stack, inStr };
}

function singleQuoteNear(raw: string, position: number): boolean {
  const start = Math.max(0, position - 12);
  const end = Math.min(raw.length, position + 40);
  return raw.slice(start, end).includes("'");
}

function buildHint(raw: string, position: number, msg: string, st: ReturnType<typeof scanStructure>): string {
  if (!msg) return '输入本身可通过 JSON.parse 校验（语法合法）；若工具仍报参数错误，请核对工具 schema 的字段名与类型';
  const before = raw.slice(0, position).trimEnd();
  const rest = raw.slice(position);
  const nextNonWs = rest.trimStart()[0];
  const atEnd = rest.trim().length === 0;
  const closers = () => [...st.stack].reverse().map((c) => (c === '{' ? '}' : ']')).join(' ');
  const wordAt = (/^([A-Za-z]+)/.exec(rest) ?? [])[1] ?? '';
  if (/Bad control character|control character/i.test(msg)) {
    return '字符串内包含未转义的换行或控制字符：字符串内的换行必须写成 \\n（反斜杠+n 两字符），禁止直接回车换行';
  }
  if (st.inStr || /Unterminated string/i.test(msg)) {
    return '字符串未闭合：请为字符串补上收尾的双引号 "；若字符串内部含有英文双引号，必须写成 \\" 转义';
  }
  if (before.endsWith(',') && (nextNonWs === '}' || nextNonWs === ']')) {
    return '尾随逗号（trailing comma）：JSON 的对象或数组最后一个成员后面不允许有逗号，请删掉末尾多出的英文逗号 ,';
  }
  if (wordAt && wordAt.length < 5 && ['tru', 'fals', 'nul'].includes(wordAt)) {
    return `字面量拼写不完整（「${wordAt}」）：JSON 只支持 true、false、null 三个字面量，请补全拼写`;
  }
  if (wordAt === 'undefined') {
    return 'JSON 不支持 undefined：请改为 null，或直接删除该字段（键与值一起删）';
  }
  if (/Expected ':'/i.test(msg)) {
    return '键名后缺少冒号 :：对象属性必须写成 "key": value（双引号键名后紧跟英文冒号再写值）';
  }
  if (/Expected property name|Expected double-quoted property name/i.test(msg)) {
    return singleQuoteNear(raw, position)
      ? '键名使用了单引号：JSON 只允许双引号，请把键名的单引号 \' 全部替换为英文双引号 "'
      : '键名未加双引号：JSON 对象的键名必须用英文双引号包裹，例如 "key": value（不能裸写 key）';
  }
  if (singleQuoteNear(raw, position) && (raw[position] === "'" || /'\s*:/.test(raw.slice(position - 1, position + 30)) || /:\s*'/.test(raw.slice(position - 2, position + 30)))) {
    return '使用了单引号：JSON 只允许双引号，请把出错处附近的键名/字符串单引号 \' 替换为双引号 "';
  }
  if (atEnd && st.stack.length > 0) {
    return `括号/对象未闭合（内容可能被截断）：按内到外顺序还需补齐闭合括号 ${closers()}（共缺 ${st.stack.length} 个）`;
  }
  if (/Expected ','/i.test(msg)) {
    return '相邻成员之间缺少英文逗号 ,（或闭合括号不匹配）：对象属性、数组元素之间必须用 , 分隔';
  }
  if (/Unexpected end of JSON input/i.test(msg)) {
    return 'JSON 输入为空或不完整被截断：请补全 JSON 对象与闭合括号后重新发起调用';
  }
  if (/Unexpected non-whitespace character after JSON/i.test(msg)) {
    return 'JSON 主体结束后多出了多余内容（多余括号或拼接串）：请只保留一个完整 JSON 值，删除多余尾巴';
  }
  const tok = escapeCtl(raw[position] ?? '(末尾)');
  return `非法 token「${tok}」：请检查该处键名是否加双引号、是否混入注释、省略号或模板变量等非 JSON 字面量`;
}

export function diagnoseJsonError(rawArgs: string): JsonErrorDiagnostic {
  const raw = typeof rawArgs === 'string' ? rawArgs : String(rawArgs ?? '');
  let msg = '';
  try { JSON.parse(raw); } catch (err) { msg = err instanceof Error ? err.message : String(err); }
  const position = resolvePosition(raw, msg);
  const before = raw.slice(0, position);
  const line = before.split('\n').length;
  const column = position - before.lastIndexOf('\n');
  const start = Math.max(0, position - 40);
  const end = Math.min(raw.length, position + 40);
  const beforeEsc = escapeCtl(raw.slice(start, position));
  const textLine = `${start > 0 ? '…' : ''}${beforeEsc}${escapeCtl(raw.slice(position, position + 1))}${escapeCtl(raw.slice(position + 1, end))}${end < raw.length ? '…' : ''}`;
  const snippet = `${textLine}\n${' '.repeat((start > 0 ? 1 : 0) + beforeEsc.length)}^`;
  return { position, line, column, snippet, hint: buildHint(raw, position, msg, scanStructure(raw)) };
}
