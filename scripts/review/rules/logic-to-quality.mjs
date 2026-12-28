/**
 * 方向 A ——「用代码逻辑审查代码质量」（logic → quality）
 *
 * 思路：站在“逻辑正确性”的视角去挑质量缺陷 —— 空 catch、错误比较、边界漏判、
 * 状态泄漏、未处理异步、吞掉的异常……量出来的是“质量债”，但每一条的根因都是
 * 逻辑推理缺口。规则全部基于 TypeScript AST，确定性判定，不依赖 LLM。
 *
 * 严重级：P0 阻断（确定的逻辑错误） / P1 严重（高置信缺陷） / P2 中等（需人工确认） / P3 提示
 */

const VALID_TYPEOF = new Set(['undefined', 'object', 'boolean', 'number', 'string', 'function', 'symbol', 'bigint']);
/** R101-C1：空 catch 体写明理由（含非空注释）→ 放行；空白/只有分隔符 → 仍判 P1。 */
export function hasSilenceJustification(blockText) {
  const inner = String(blockText ?? '').replace(/^[\s{]*/, '').replace(/[\s}]*$/, '');
  if (inner.length === 0) return false;
  const strip = (m, c) => (m.replace(c, '').length > 0 ? 'X' : '');
  return /X/.test(inner.replace(/\/\*[\s\S]*?\*\//g, (m) => strip(m, /[/*\s]/g)).replace(/\/\/[^\n]*/g, (m) => strip(m, /[//\s]/g)));
}

const ASSIGN_OPS = new Set(['EqualsToken', 'PlusEqualsToken', 'MinusEqualsToken', 'AsteriskEqualsToken', 'AsteriskAsteriskEqualsToken', 'SlashEqualsToken', 'PercentEqualsToken', 'LessThanLessThanEqualsToken', 'GreaterThanGreaterThanEqualsToken', 'GreaterThanGreaterThanGreaterThanEqualsToken', 'AmpersandEqualsToken', 'BarEqualsToken', 'CaretEqualsToken', 'AmpersandAmpersandEqualsToken', 'BarBarEqualsToken', 'QuestionQuestionEqualsToken']);

function funcSymbol(entry, ts) {
  for (let i = entry.ancestors.length - 1; i >= 0; i--) {
    const a = entry.ancestors[i];
    if (ts.isFunctionDeclaration(a) || ts.isFunctionExpression(a) || ts.isArrowFunction(a) || ts.isMethodDeclaration(a)) {
      const n = a.name;
      if (n && ts.isIdentifier(n)) return n.text;
      return '<anonymous>';
    }
  }
  return '<module>';
}

function lineCol(ctx, node) {
  const p = ctx.sf.getLineAndCharacterOfPosition(node.getStart(ctx.sf));
  return { line: p.line + 1, column: p.character + 1 };
}

export const RULES = [
  {
    id: 'L2Q-empty-catch',
    severity: 'P1',
    title: '空 catch 块吞掉异常',
    why: 'catch 体没有任何语句，异常被静默吞掉；调用方会以为操作成功，后续状态与真实不一致。',
    fix: '至少记录上下文并重抛/返回显式错误态（fail-closed），或写明为何可忽略。',
    check(ctx) {
      const out = [];
      const { ts, nodes } = ctx;
      for (const e of nodes) {
        if (!ts.isCatchClause(e.node) || e.node.block.statements.length !== 0) continue;
        const silenced = hasSilenceJustification(e.node.block.getText(ctx.sf));
        out.push({ ...lineCol(ctx, e.node), symbol: funcSymbol(e, ts), evidence: silenced ? 'catch () { /* 有据 */ }' : 'catch () {}', silenced });
      }
      return out;
    },
  },
  {
    id: 'L2Q-eqeqeq',
    severity: 'P2',
    title: '使用 == / != 宽松比较（非 null 惯用法）',
    why: '宽松比较会触发隐式类型转换（"" == 0、[] == ![]），是条件分支误判的经典来源。',
    fix: '改用 === / !==；仅在判空时保留 == null（并加注释）。',
    check(ctx) {
      const out = [];
      const { ts, nodes } = ctx;
      for (const e of nodes) {
        if (!ts.isBinaryExpression(e.node)) continue;
        const k = e.node.operatorToken.kind;
        if (k !== ts.SyntaxKind.EqualsEqualsToken && k !== ts.SyntaxKind.ExclamationEqualsToken) continue;
        const l = e.node.left;
        const r = e.node.right;
        const isNullish = (n) =>
          n.kind === ts.SyntaxKind.NullKeyword ||
          (ts.isIdentifier(n) && n.text === 'undefined');
        if (isNullish(l) || isNullish(r)) continue;
        out.push({ ...lineCol(ctx, e.node), symbol: funcSymbol(e, ts), evidence: e.node.getText(ctx.sf).slice(0, 120) });
      }
      return out;
    },
  },
  {
    id: 'L2Q-nan-compare',
    severity: 'P0',
    title: '与 NaN 直接比较（恒为 false）',
    why: 'NaN === NaN 永远是 false；条件永远不会成立，分支形同死代码。',
    fix: '改用 Number.isNaN(x)。',
    check(ctx) {
      const out = [];
      const { ts, nodes } = ctx;
      for (const e of nodes) {
        if (!ts.isBinaryExpression(e.node)) continue;
        const k = e.node.operatorToken.kind;
        if (k !== ts.SyntaxKind.EqualsEqualsToken && k !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
            k !== ts.SyntaxKind.ExclamationEqualsToken && k !== ts.SyntaxKind.ExclamationEqualsEqualsToken) continue;
        const isNaN = (n) => ts.isIdentifier(n) && n.text === 'NaN';
        if (isNaN(e.node.left) || isNaN(e.node.right)) {
          out.push({ ...lineCol(ctx, e.node), symbol: funcSymbol(e, ts), evidence: e.node.getText(ctx.sf).slice(0, 120) });
        }
      }
      return out;
    },
  },
  {
    id: 'L2Q-bad-typeof',
    severity: 'P0',
    title: 'typeof 比较值拼写错误',
    why: 'typeof 的结果只可能是 8 个固定字符串之一，其它写法永远为假（如 "strng" / "Number"）。',
    fix: '改为合法的 typeof 结果字符串。',
    check(ctx) {
      const out = [];
      const { ts, nodes } = ctx;
      for (const e of nodes) {
        if (!ts.isBinaryExpression(e.node)) continue;
        if (e.node.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
            e.node.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsToken) continue;
        for (const [a, b] of [[e.node.left, e.node.right], [e.node.right, e.node.left]]) {
          if (a.kind === ts.SyntaxKind.TypeOfExpression && ts.isStringLiteral(b) && !VALID_TYPEOF.has(b.text)) {
            out.push({ ...lineCol(ctx, e.node), symbol: funcSymbol(e, ts), evidence: e.node.getText(ctx.sf).slice(0, 120) });
          }
        }
      }
      return out;
    },
  },
  {
    id: 'L2Q-self-compare',
    severity: 'P1',
    title: '同一表达式与自身比较（分支恒真）',
    why: 'x === x 除 NaN 外恒为 true，通常是复制粘贴或变量名写错导致的条件失效。',
    fix: '确认比较对象是否写错；若目的就是判 NaN 请改用 Number.isNaN。',
    check(ctx) {
      const out = [];
      const { ts, nodes } = ctx;
      for (const e of nodes) {
        if (!ts.isBinaryExpression(e.node)) continue;
        if (e.node.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
            e.node.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsToken) continue;
        const l = e.node.left.getText(ctx.sf).trim();
        const r = e.node.right.getText(ctx.sf).trim();
        if (l.length > 0 && l === r) {
          out.push({ ...lineCol(ctx, e.node), symbol: funcSymbol(e, ts), evidence: e.node.getText(ctx.sf).slice(0, 120) });
        }
      }
      return out;
    },
  },
  {
    id: 'L2Q-assign-in-condition',
    severity: 'P0',
    title: '条件表达式中出现赋值',
    why: 'if (a = b) 把比较写成了赋值，条件恒按 b 的真值走，是经典缺陷。',
    fix: '改为比较运算符；确需赋值的请拆成独立语句。',
    check(ctx) {
      const out = [];
      const { ts, nodes } = ctx;
      const condOf = (n) => {
        if (ts.isIfStatement(n) || ts.isWhileStatement(n) || ts.isDoStatement(n)) return n.expression;
        if (ts.isForStatement(n)) return n.condition;
        return undefined;
      };
      for (const e of nodes) {
        const cond = condOf(e.node);
        if (!cond) continue;
        const bad = findAssign(cond, ts);
        if (bad) out.push({ ...lineCol(ctx, bad), symbol: funcSymbol(e, ts), evidence: bad.getText(ctx.sf).slice(0, 120) });
      }
      return out;
    },
  },
  {
    id: 'L2Q-await-in-loop',
    severity: 'P2',
    title: '循环体内 await（串行等待 / 并发语义）',
    why: '逐条串行 await 会让 N 次请求变成 N 倍延迟；反过来若放进 forEach(async) 又会被并发执行且无人等待。',
    fix: '确认语义：独立请求用 Promise.all 并发；必须串行的加注释说明。',
    check(ctx) {
      const out = [];
      const { ts, nodes } = ctx;
      const isLoop = (n) =>
        ts.isForStatement(n) || ts.isForInStatement(n) || ts.isForOfStatement(n) || ts.isWhileStatement(n) || ts.isDoStatement(n);
      for (const e of nodes) {
        if (!isLoop(e.node)) continue;
        if (ts.isForOfStatement(e.node) && e.node.awaitModifier) continue; // for await 本身是流式消费
        const body = e.node.statement;
        if (hasAwait(body, ts)) {
          out.push({ ...lineCol(ctx, e.node), symbol: funcSymbol(e, ts), evidence: e.node.getText(ctx.sf).split('\n')[0].slice(0, 120) });
        }
      }
      return out;
    },
  },
  {
    id: 'L2Q-sort-no-comparator',
    severity: 'P2',
    title: '.sort() 未传比较函数',
    why: '默认按字符串字典序排序，数字数组会出现 [1, 10, 2] 这类错误顺序。',
    fix: '数字排序改 .sort((a, b) => a - b)。',
    check(ctx) {
      const out = [];
      const { ts, nodes } = ctx;
      for (const e of nodes) {
        if (!ts.isCallExpression(e.node)) continue;
        const ex = e.node.expression;
        if (ts.isPropertyAccessExpression(ex) && ex.name.text === 'sort' && e.node.arguments.length === 0) {
          out.push({ ...lineCol(ctx, e.node), symbol: funcSymbol(e, ts), evidence: e.node.getText(ctx.sf).slice(0, 120) });
        }
      }
      return out;
    },
  },
  {
    id: 'L2Q-reduce-no-initial',
    severity: 'P2',
    title: 'reduce/reduceRight 未提供初始值',
    why: '空数组会直接抛 TypeError，且无初始值时首元素被当作累加器，类型语义常与预期不符。',
    fix: '传入初始值 reduce(fn, init)。',
    check(ctx) {
      const out = [];
      const { ts, nodes } = ctx;
      for (const e of nodes) {
        if (!ts.isCallExpression(e.node)) continue;
        const ex = e.node.expression;
        if (ts.isPropertyAccessExpression(ex) && (ex.name.text === 'reduce' || ex.name.text === 'reduceRight') &&
            e.node.arguments.length < 2) {
          out.push({ ...lineCol(ctx, e.node), symbol: funcSymbol(e, ts), evidence: e.node.getText(ctx.sf).slice(0, 120) });
        }
      }
      return out;
    },
  },
  {
    id: 'L2Q-async-without-await',
    severity: 'P3',
    title: 'async 函数体内没有任何 await',
    why: '函数被标成 async 却未等待任何 Promise，调用方会误以为它做了异步编排；异常也会变成 rejected promise 而非同步抛出。',
    fix: '去掉 async 或补齐真实 await；若为接口约定请注释说明。',
    check(ctx) {
      const out = [];
      const { ts, nodes } = ctx;
      for (const e of nodes) {
        const n = e.node;
        const isFn = ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n);
        if (!isFn) continue;
        const mods = n.modifiers || [];
        if (!mods.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)) continue;
        const body = n.body;
        if (!body) continue; // 声明重载
        if (hasAwait(body, ts)) continue;
        out.push({ ...lineCol(ctx, n), symbol: funcSymbol(e, ts), evidence: (funcOrAnon(n, ts) + ' async (...)').slice(0, 120) });
      }
      return out;
    },
  },
  {
    id: 'L2Q-new-promise-async',
    severity: 'P1',
    title: 'new Promise 的 executor 写成 async',
    why: 'async executor 抛出的异常不会触发 reject，反而变成未处理的 rejection，Promise 永远挂起。',
    fix: 'executor 保持同步，内部用 promise 链或 async IIFE + try/catch 调用 resolve/reject。',
    check(ctx) {
      const out = [];
      const { ts, nodes } = ctx;
      for (const e of nodes) {
        if (!ts.isNewExpression(e.node)) continue;
        const ex = e.node.expression;
        if (!(ts.isIdentifier(ex) && ex.text === 'Promise')) continue;
        const a0 = e.node.arguments?.[0];
        if (!a0) continue;
        if ((ts.isArrowFunction(a0) || ts.isFunctionExpression(a0)) &&
            (a0.modifiers || []).some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)) {
          out.push({ ...lineCol(ctx, e.node), symbol: funcSymbol(e, ts), evidence: 'new Promise(async ...)' });
        }
      }
      return out;
    },
  },
  {
    id: 'L2Q-parseint-no-radix',
    severity: 'P3',
    title: 'parseInt 未指定进制',
    why: '历史遗留的 0x/0 前缀解析歧义；显式 radix 才能锁定十进制语义。',
    fix: '改为 parseInt(x, 10) 或 Number(x)。',
    check(ctx) {
      const out = [];
      const { ts, nodes } = ctx;
      for (const e of nodes) {
        if (!ts.isCallExpression(e.node)) continue;
        const ex = e.node.expression;
        const isParseInt =
          (ts.isIdentifier(ex) && ex.text === 'parseInt') ||
          (ts.isPropertyAccessExpression(ex) && ex.name.text === 'parseInt');
        if (isParseInt && e.node.arguments.length === 1) {
          out.push({ ...lineCol(ctx, e.node), symbol: funcSymbol(e, ts), evidence: e.node.getText(ctx.sf).slice(0, 120) });
        }
      }
      return out;
    },
  },
  {
    id: 'L2Q-regex-global-test',
    severity: 'P2',
    title: '带 g/y 标志的正则直接 .test()/.exec()',
    why: 'g/y 正则的 lastIndex 会在多次调用间保留，同一正则第二次匹配可能从上次位置继续，结果随机。',
    fix: '去掉 g/y 标志，或每次新建正则，或用 matchAll。',
    check(ctx) {
      const out = [];
      const { ts, nodes } = ctx;
      for (const e of nodes) {
        if (e.node.kind !== ts.SyntaxKind.RegularExpressionLiteral) continue;
        const text = e.node.text || '';
        const last = text.lastIndexOf('/');
        if (last <= 0) continue;
        const flags = text.slice(last + 1);
        if (!flags.includes('g') && !flags.includes('y')) continue;
        const p = e.node.parent;
        if (p && ts.isPropertyAccessExpression(p) && (p.name.text === 'test' || p.name.text === 'exec')) {
          out.push({ ...lineCol(ctx, e.node), symbol: funcSymbol(e, ts), evidence: text.slice(0, 120) });
        }
      }
      return out;
    },
  },
  {
    id: 'L2Q-throw-string',
    severity: 'P2',
    title: 'throw 字符串/数字字面量',
    why: '抛出非 Error 对象会丢失堆栈与 name/message 结构，上层按 instanceof Error 处理会失效。',
    fix: '改为 throw new Error(msg)。',
    check(ctx) {
      const out = [];
      const { ts, nodes } = ctx;
      for (const e of nodes) {
        if (!ts.isThrowStatement(e.node)) continue;
        const x = e.node.expression;
        if (!x) continue;
        if (ts.isStringLiteral(x) || ts.isNumericLiteral(x) || ts.isNoSubstitutionTemplateLiteral(x) || ts.isTemplateExpression(x)) {
          out.push({ ...lineCol(ctx, e.node), symbol: funcSymbol(e, ts), evidence: x.getText(ctx.sf).slice(0, 120) });
        }
      }
      return out;
    },
  },
  {
    id: 'L2Q-for-in-no-hasown',
    severity: 'P2',
    title: 'for...in 未过滤原型链属性',
    why: 'for...in 会枚举原型链上的可枚举属性；对 Object.create(null) 之外的对象直接使用会拿到非自有键。',
    fix: '加 Object.prototype.hasOwnProperty.call(obj, k) / Object.hasOwn 过滤，或改用 Object.keys。',
    check(ctx) {
      const out = [];
      const { ts, nodes } = ctx;
      for (const e of nodes) {
        if (!ts.isForInStatement(e.node)) continue;
        const has = subtreeHasText(e.node.statement, ts, (n) => {
          if (ts.isPropertyAccessExpression(n) && (n.name.text === 'hasOwnProperty' || n.name.text === 'hasOwn')) return true;
          if (ts.isIdentifier(n) && n.text === 'hasOwn') return true;
          return false;
        });
        if (!has) {
          out.push({ ...lineCol(ctx, e.node), symbol: funcSymbol(e, ts), evidence: e.node.getText(ctx.sf).split('\n')[0].slice(0, 120) });
        }
      }
      return out;
    },
  },
  {
    id: 'L2Q-foreach-async',
    severity: 'P2',
    title: 'forEach 的回调是 async',
    why: 'forEach 不等待 async 回调，Promise 全部悬空；错误变成未处理 rejection，且顺序/并发都不受控。',
    fix: '改用 for...of + await，或 Promise.all(arr.map(async ...))。',
    check(ctx) {
      const out = [];
      const { ts, nodes } = ctx;
      for (const e of nodes) {
        if (!ts.isCallExpression(e.node)) continue;
        const ex = e.node.expression;
        if (!(ts.isPropertyAccessExpression(ex) && ex.name.text === 'forEach')) continue;
        const cb = e.node.arguments?.[0];
        if (cb && (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb)) &&
            (cb.modifiers || []).some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)) {
          out.push({ ...lineCol(ctx, e.node), symbol: funcSymbol(e, ts), evidence: e.node.getText(ctx.sf).split('\n')[0].slice(0, 120) });
        }
      }
      return out;
    },
  },
  {
    id: 'L2Q-promise-catch-swallow',
    severity: 'P2',
    title: '.catch() 回调吞掉错误',
    why: '.catch(() => {}) / .catch(() => null) 把失败静默转成成功路径，调用链下游看到的是假成功。',
    fix: '捕获后记录并 rethrow，或返回显式错误结果。',
    check(ctx) {
      const out = [];
      const { ts, nodes } = ctx;
      for (const e of nodes) {
        if (!ts.isCallExpression(e.node)) continue;
        const ex = e.node.expression;
        if (!(ts.isPropertyAccessExpression(ex) && ex.name.text === 'catch')) continue;
        const cb = e.node.arguments?.[0];
        if (!cb) continue;
        if (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb)) {
          const b = cb.body;
          const empty =
            (ts.isBlock(b) && b.statements.length === 0) ||
            b.kind === ts.SyntaxKind.NullKeyword ||
            (ts.isIdentifier(b) && b.text === 'undefined');
          if (empty) {
            out.push({ ...lineCol(ctx, e.node), symbol: funcSymbol(e, ts), evidence: e.node.getText(ctx.sf).split('\n')[0].slice(0, 120) });
          }
        }
      }
      return out;
    },
  },
  {
    id: 'L2Q-todo-debt',
    severity: 'P3',
    title: '源码中的 TODO / FIXME / HACK 标记',
    why: '未完成的逻辑约定散落在注释里；数量上升意味着“已知但未处理的逻辑缺口”在累积。',
    fix: '建 issue 跟踪或当场闭环；修复时同步删除标记。',
    check(ctx) {
      const out = [];
      const re = /\b(TODO|FIXME|HACK|XXX)\b/;
      for (let i = 0; i < ctx.lines.length; i++) {
        const ln = ctx.lines[i];
        const m = re.exec(ln);
        if (!m) continue;
        const isComment = ln.includes('//') || ln.trim().startsWith('*') || ln.trim().startsWith('/*');
        if (!isComment) continue;
        out.push({ line: i + 1, column: m.index + 1, symbol: '<module>', evidence: ln.trim().slice(0, 120) });
      }
      return out;
    },
  },
];

// ── helpers ────────────────────────────────────────────────────────────────

function funcOrAnon(n, ts) {
  if (n.name && ts.isIdentifier(n.name)) return n.name.text;
  return '<anonymous>';
}

function hasAwait(node, ts) {
  let found = false;
  const rec = (n, root) => {
    if (found) return;
    if (!root && (ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n))) return;
    if (n.kind === ts.SyntaxKind.AwaitExpression) {
      found = true;
      return;
    }
    for (const c of n.getChildren()) rec(c, false);
  };
  rec(node, true);
  return found;
}

function findAssign(cond, ts) {
  let hit = null;
  const rec = (n) => {
    if (hit) return;
    if (ts.isBinaryExpression(n) && ASSIGN_OPS.has(ts.SyntaxKind[n.operatorToken.kind])) {
      hit = n;
      return;
    }
    if (ts.isArrowFunction(n) || ts.isFunctionExpression(n)) return;
    for (const c of n.getChildren()) rec(c);
  };
  rec(cond);
  return hit;
}

function subtreeHasText(node, ts, pred) {
  let found = false;
  const rec = (n, root) => {
    if (found) return;
    if (!root && (ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n))) return;
    if (pred(n)) {
      found = true;
      return;
    }
    for (const c of n.getChildren()) rec(c, false);
  };
  rec(node, true);
  return found;
}
