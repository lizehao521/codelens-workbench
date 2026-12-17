/**
 * 方向 B ——「用代码质量审查代码逻辑」（quality → logic）
 *
 * 思路：质量度量本身就是逻辑风险的代理指标。高复杂度函数 = 分支组合爆炸，
 * 深嵌套 = 状态空间失控，`as any`/`@ts-ignore` = 类型系统失明区，循环依赖 =
 * 初始化顺序不确定。这些“质量信号”会指出哪些逻辑最可能有 bug。
 *
 * 这一方向输出的是“逻辑风险热点”，与方向 A 的“逻辑缺陷信号”在函数级交叉。
 */
import { computeMetrics } from '../lib/ast.mjs';

function lineCol(ctx, node) {
  const p = ctx.sf.getLineAndCharacterOfPosition(node.getStart(ctx.sf));
  return { line: p.line + 1, column: p.character + 1 };
}

export const THRESHOLDS = {
  HIGH_CYCLOMATIC: 16,
  DEEP_NESTING: 4,
  LONG_FUNCTION: 90,
  MANY_PARAMS: 6,
  BOOLEAN_CHAIN: 6,
  LONG_LINE: 220,
  DUP_WINDOW: 3,
  DUP_MIN_CHARS: 100,
};

export const RULES = [
  {
    id: 'Q2L-high-cyclomatic',
    severity: 'P2',
    title: '函数圈复杂度过高',
    why: '圈复杂度 = 独立路径数。≥16 的函数分支组合爆炸，单测很难覆盖全部路径，逻辑缺陷密度显著更高。',
    fix: '按分支语义拆分纯函数，逐分支补边界用例。',
    check(ctx) {
      const out = [];
      for (const fn of ctx.functions) {
        const m = ctx.getMetrics(fn);
        if (m.cyclomatic >= THRESHOLDS.HIGH_CYCLOMATIC) {
          out.push({ ...lineCol(ctx, fn), symbol: fnName(fn, ctx.ts), evidence: `cyclomatic=${m.cyclomatic} lines=${m.lineCount} depth=${m.maxDepth}` });
        }
      }
      return out;
    },
  },
  {
    id: 'Q2L-deep-nesting',
    severity: 'P3',
    title: '嵌套深度过大',
    why: '嵌套 > 4 层时，读者很难在所有分支组合下保持正确的心智模型，边界条件极易漏判。',
    fix: '用守卫语句提前 return，或抽成独立函数。',
    check(ctx) {
      const out = [];
      for (const fn of ctx.functions) {
        const m = ctx.getMetrics(fn);
        if (m.maxDepth >= THRESHOLDS.DEEP_NESTING) {
          out.push({ ...lineCol(ctx, fn), symbol: fnName(fn, ctx.ts), evidence: `maxDepth=${m.maxDepth} cyclomatic=${m.cyclomatic}` });
        }
      }
      return out;
    },
  },
  {
    id: 'Q2L-long-function',
    severity: 'P3',
    title: '函数过长',
    why: '超过 90 行的函数通常同时承担多个职责，局部变量生命周期长、共享状态多，改一处易伤另一处。',
    fix: '按输入→计算→副作用三段拆分；拆分后补回归测试。',
    check(ctx) {
      const out = [];
      for (const fn of ctx.functions) {
        const m = ctx.getMetrics(fn);
        if (m.lineCount >= THRESHOLDS.LONG_FUNCTION) {
          out.push({ ...lineCol(ctx, fn), symbol: fnName(fn, ctx.ts), evidence: `lines=${m.lineCount} cyclomatic=${m.cyclomatic}` });
        }
      }
      return out;
    },
  },
  {
    id: 'Q2L-many-params',
    severity: 'P3',
    title: '函数参数过多（≥6）',
    why: '参数位置一旦错位（尤其同类型相邻参数），调用方不会报错但语义全错。',
    fix: '改为具名对象参数（options object）。',
    check(ctx) {
      const out = [];
      for (const fn of ctx.functions) {
        const m = ctx.getMetrics(fn);
        if (m.paramCount >= THRESHOLDS.MANY_PARAMS) {
          out.push({ ...lineCol(ctx, fn), symbol: fnName(fn, ctx.ts), evidence: `params=${m.paramCount}` });
        }
      }
      return out;
    },
  },
  {
    id: 'Q2L-any-escape',
    severity: 'P2',
    title: 'any 类型逃逸（类型系统失明）',
    why: '每处 any 都是编译器看不见的逻辑盲区：字段改名/结构变化不会被类型检查拦住。',
    fix: '用具体类型、unknown + 收窄或 zod schema 替代。',
    check(ctx) {
      const out = [];
      const { ts, nodes } = ctx;
      for (const e of nodes) {
        if (e.node.kind === ts.SyntaxKind.AnyKeyword) {
          out.push({ ...lineCol(ctx, e.node), symbol: '<type>', evidence: e.node.getText(ctx.sf).slice(0, 80) || 'any' });
        }
      }
      return out;
    },
  },
  {
    id: 'Q2L-ts-directive',
    severity: 'P2',
    title: '@ts-ignore / @ts-expect-error 压制类型检查',
    why: '显式屏蔽编译器报错的位置，往往就是类型不匹配、逻辑已写错的位置。',
    fix: '修复类型错误本身；确需保留时附带原因与清理期限。',
    check(ctx) {
      const out = [];
      for (let i = 0; i < ctx.lines.length; i++) {
        const m = /@ts-(ignore|expect-error|nocheck)\b/.exec(ctx.lines[i]);
        if (m) out.push({ line: i + 1, column: m.index + 1, symbol: '<module>', evidence: ctx.lines[i].trim().slice(0, 120) });
      }
      return out;
    },
  },
  {
    id: 'Q2L-non-null-assertion',
    severity: 'P3',
    title: '非空断言 x! 隐藏 null/undefined 分支',
    why: 'x! 让编译器放弃判空检查；一旦运行时为 null，错误位置离根因很远，难排查。',
    fix: '补显式判空或收窄；无法避免时注释依据。',
    check(ctx) {
      const out = [];
      const { ts, nodes } = ctx;
      for (const e of nodes) {
        if (ts.isNonNullExpression(e.node)) {
          out.push({ ...lineCol(ctx, e.node), symbol: '<expr>', evidence: e.node.getText(ctx.sf).slice(0, 100) });
        }
      }
      return out;
    },
  },
  {
    id: 'Q2L-dead-top-level',
    severity: 'P3',
    title: '顶层声明未被引用且未导出（死代码）',
    why: '死代码会让人误以为某条逻辑仍生效；也可能是重构后遗留，掩盖真实调用链。',
    fix: '删除，或补上导出/引用。',
    check(ctx) {
      const out = [];
      const { ts, sf } = ctx;
      const declared = [];
      const exportedNames = new Set();
      for (const st of sf.statements) {
        const mods = st.modifiers || [];
        const isExported = mods.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
        if (ts.isFunctionDeclaration(st) && st.name) {
          if (isExported) exportedNames.add(st.name.text);
          else declared.push({ name: st.name.text, node: st.name });
        } else if (ts.isVariableStatement(st)) {
          for (const d of st.declarationList.declarations) {
            if (ts.isIdentifier(d.name)) {
              if (isExported) exportedNames.add(d.name.text);
              else declared.push({ name: d.name.text, node: d.name });
            }
          }
        }
      }
      // `export { foo }` 形式
      for (const st of sf.statements) {
        if (ts.isExportDeclaration(st) && st.exportClause && ts.isNamedExports(st.exportClause)) {
          for (const spec of st.exportClause.elements) exportedNames.add((spec.propertyName || spec.name).text);
        }
      }
      if (declared.length === 0) return out;
      const refCount = new Map();
      for (const e of ctx.nodes) {
        if (ts.isIdentifier(e.node)) {
          refCount.set(e.node.text, (refCount.get(e.node.text) || 0) + 1);
        }
      }
      for (const d of declared) {
        if (exportedNames.has(d.name)) continue;
        const c = refCount.get(d.name) || 0;
        if (c <= 1) { // 只有声明自身那次
          out.push({ ...lineCol(ctx, d.node), symbol: d.name, evidence: `${d.name} 无引用` });
        }
      }
      return out;
    },
  },
  {
    id: 'Q2L-boolean-chain',
    severity: 'P3',
    title: '布尔表达式链过长（≥6 项）',
    why: '长 && / || 链的求值顺序与短路副作用很难心算，优先级/括号误写会造成条件恒真或恒假。',
    fix: '抽成具名布尔函数或拆成 if/else 阶梯。',
    check(ctx) {
      const out = [];
      const { ts, nodes } = ctx;
      const sameOp = (n, kind) => ts.isBinaryExpression(n) && n.operatorToken.kind === kind;
      const chainLen = (n, kind) => {
        if (sameOp(n, kind)) return chainLen(n.left, kind) + chainLen(n.right, kind) + 1;
        return 1;
      };
      for (const e of nodes) {
        const n = e.node;
        if (!ts.isBinaryExpression(n)) continue;
        const k = n.operatorToken.kind;
        if (k !== ts.SyntaxKind.AmpersandAmpersandToken && k !== ts.SyntaxKind.BarBarToken) continue;
        if (e.ancestors.length && sameOp(e.ancestors[e.ancestors.length - 1], k)) continue; // 只报最外层
        const len = chainLen(n, k);
        if (len >= THRESHOLDS.BOOLEAN_CHAIN) {
          out.push({ ...lineCol(ctx, n), symbol: '<expr>', evidence: `chain=${len} ${n.getText(ctx.sf).slice(0, 100)}` });
        }
      }
      return out;
    },
  },
  {
    id: 'Q2L-duplicate-block',
    severity: 'P3',
    title: '文件内重复语句块',
    why: '复制粘贴的代码块是“改一处漏一处”的高发地：逻辑规则变了，副本仍是旧行为。',
    fix: '抽成共享 helper，让规则只有一份事实来源。',
    check(ctx) {
      const out = [];
      const { ts, sf, lines } = ctx;
      const norm = (s) => s.replace(/\s+/g, ' ').trim();
      const seen = new Map();
      const walkBlock = (node) => {
        if (ts.isBlock(node) || ts.isCaseClause(node) || ts.isDefaultClause(node)) {
          const stmts = node.statements || [];
          for (let i = 0; i + THRESHOLDS.DUP_WINDOW <= stmts.length; i++) {
            const window = stmts.slice(i, i + THRESHOLDS.DUP_WINDOW);
            const text = norm(window.map((s) => s.getText(sf)).join(';'));
            if (text.length < THRESHOLDS.DUP_MIN_CHARS) continue;
            const startLine = sf.getLineAndCharacterOfPosition(window[0].getStart(sf)).line + 1;
            const first = seen.get(text);
            if (first === undefined) seen.set(text, startLine);
            else if (first !== startLine) {
              out.push({ line: startLine, column: 1, symbol: '<block>', evidence: `与第 ${first} 行起的 ${THRESHOLDS.DUP_WINDOW} 条语句重复` });
            }
          }
        }
        for (const c of node.getChildren(sf)) walkBlock(c);
      };
      walkBlock(sf);
      return out;
    },
  },
  {
    id: 'Q2L-long-line',
    severity: 'P3',
    title: '超长行（>220 字符）',
    why: '超长单行通常意味着深层内联表达式，逻辑层级被压缩在一行里，评审时最容易被跳过。',
    fix: '拆行并抽出中间变量命名语义。',
    check(ctx) {
      const out = [];
      for (let i = 0; i < ctx.lines.length; i++) {
        if (ctx.lines[i].length > THRESHOLDS.LONG_LINE) {
          out.push({ line: i + 1, column: THRESHOLDS.LONG_LINE + 1, symbol: '<line>', evidence: `len=${ctx.lines[i].length}` });
        }
      }
      return out;
    },
  },
];

function fnName(fn, ts) {
  if (fn.name && (ts.isIdentifier(fn.name) || ts.isPrivateIdentifier(fn.name))) return fn.name.text;
  const p = fn.parent;
  if (p && ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
  if (p && (ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p)) && ts.isIdentifier(p.name)) return p.name.text;
  return '<anonymous>';
}

/**
 * 项目级规则：相对 import 形成的循环依赖。
 * 循环依赖会让模块初始化顺序依赖加载器实现，典型的“某个导出在启动时是 undefined”。
 */
export function analyzeImportCycles(fileCtxs) {
  const deps = new Map(); // relPath -> Set<relPath>
  const allFiles = new Set(fileCtxs.map((c) => c.relPath));

  const resolveRel = (from, spec) => {
    if (!spec.startsWith('.')) return null;
    const base = from.replace(/\/[^/]+$/, '');
    const parts = (base + '/' + spec).split('/');
    const stack = [];
    for (const p of parts) {
      if (p === '..') stack.pop();
      else if (p !== '.' && p !== '') stack.push(p);
    }
    const s = stack.join('/');
    for (const cand of [s, s + '.ts', s + '.tsx', s + '/index.ts', s + '/index.tsx']) {
      if (allFiles.has(cand)) return cand;
    }
    return null;
  };

  for (const c of fileCtxs) {
    const set = new Set();
    for (const st of c.sf.statements) {
      if (st.moduleSpecifier && c.ts.isStringLiteral(st.moduleSpecifier)) {
        // 类型导入编译期擦除，不构成运行时循环依赖（`import type { X } from` / `import { type X }`）
        if (st.importClause?.isTypeOnly) continue;
        if (st.importClause?.namedBindings && c.ts.isNamedImports(st.importClause.namedBindings)) {
          const els = st.importClause.namedBindings.elements;
          if (els.length > 0 && els.every((e) => e.isTypeOnly)) continue;
        }
        if (st.isTypeOnly) continue;
        const r = resolveRel(c.relPath, st.moduleSpecifier.text);
        if (r) set.add(r);
      }
    }
    deps.set(c.relPath, set);
  }

  const findings = [];
  const state = new Map(); // 0 unvisited, 1 visiting, 2 done
  const stack = [];
  const reported = new Set();

  const dfs = (node) => {
    state.set(node, 1);
    stack.push(node);
    for (const nxt of deps.get(node) || []) {
      const s = state.get(nxt) || 0;
      if (s === 0) dfs(nxt);
      else if (s === 1) {
        const idx = stack.indexOf(nxt);
        const cycle = stack.slice(idx);
        const key = [...cycle].sort().join('|');
        if (!reported.has(key)) {
          reported.add(key);
          const ctx = fileCtxs.find((c) => c.relPath === nxt);
          findings.push({
            rule: 'Q2L-import-cycle',
            severity: 'P1',
            direction: 'quality->logic',
            file: nxt,
            line: 1,
            column: 1,
            symbol: '<module>',
            message: `模块循环依赖（${cycle.length} 环）：${cycle.join(' -> ')} -> ${nxt}`,
            evidence: cycle.join(' -> '),
            suggestion: '把共享类型抽到 types 模块，或反转依赖方向打破环。',
            ...(ctx ? {} : {}),
          });
        }
      }
    }
    stack.pop();
    state.set(node, 2);
  };
  for (const f of allFiles) state.set(f, 0);
  for (const f of allFiles) if (!state.get(f)) dfs(f);
  return findings;
}
