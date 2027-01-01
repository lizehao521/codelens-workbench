/**
 * self-upgrade-loop 辅助函数（R148-T3-C4 自 self-upgrade-loop.ts 抽取，零行为变化）。
 * 原顶层常量 SERVER / WORK / LEDGER 依赖 .env 加载结果；由主脚本算出后调用
 * initLoopHelperPaths 注入，函数体内按调用时取值，与原实现同值。
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { timeoutMarker } from './dispatch-timeout.mjs';
import { pickFenceEvidence } from './fence-diag.mjs';
import type { TaskSpec } from '../self-upgrade-loop.js';

let SERVER = process.cwd();
let WORK = path.join(SERVER, '..', '.self-upgrade', 'loop');
let LEDGER = path.join(SERVER, '..', '.self-upgrade', 'ledger.jsonl');

/** 主脚本在 .env 加载后注入真实路径上下文；所有函数按调用时取值。 */
export function initLoopHelperPaths(p: { server: string; work: string; ledger: string }): void {
  SERVER = p.server;
  WORK = p.work;
  LEDGER = p.ledger;
}

/**
 * Windows 下 `shell: true` 会把参数原样拼进命令行，**不做任何转义**。
 * 本项目的路径含有空格与括号（`新建文件夹 (2)`），于是
 *   --feedback-file=C:\...\新建文件夹 (2)\...\fb.txt
 * 会被拆成两个参数，npx 直接 3 秒退非零——第一版循环的第 2、3 次尝试就是这么「失败」的，
 * 而真实原因是调度器自己崩了，不是 Agent 不干活。参数里只要可能含空格就必须自己加引号。
 */
function quoteArg(a: string): string {
  if (process.platform !== 'win32') return a;
  if (!/[\s()&|<>^"]/.test(a)) return a;
  // Windows 命令行里双引号内的双引号用两个双引号转义。
  return `"${a.replace(/"/g, '""')}"`;
}

export function run(cmd: string, args: string[], timeoutMs: number, extraEnv?: NodeJS.ProcessEnv, cwd?: string): { ok: boolean; out: string } {
  const useShell = process.platform === 'win32';
  try {
    const out = execFileSync(cmd, useShell ? args.map(quoteArg) : args, {
      cwd: cwd ?? SERVER,
      encoding: 'utf8',
      timeout: timeoutMs,
      shell: useShell,
      stdio: 'pipe',
      env: extraEnv ? { ...process.env, ...extraEnv } : process.env,
    });
    return { ok: true, out };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message?: string; code?: string; signal?: string };
    const out = `${err.stdout ?? ''}${err.stderr ?? ''}`;
    // 超时信号必须留在输出里：只回 stdout 的话，「被外层掐断」和「跑完了但没做对」
    // 长得一模一样，归因只能落到实现层并计入 Agent 能力账。
    const marker = timeoutMarker(err, timeoutMs);
    return { ok: false, out: `${out}${marker}` || (err.message ?? '') };
  }
}

export function fenceArgs(spec: TaskSpec, otherPendingJudges: string[] = []): string[] {
  const args = [
    'scripts/check-self-upgrade.mjs',
    `--package=${spec.package ?? 'server'}`,
    `--allowed=${spec.allowed.join(',')}`,
    `--judge=${spec.judge}`,
    '--full',
  ];
  // 全量回归必须排除「别的还没做的题」的判据：那些判据按设计此刻是红的
  // （A3 基线红），放进全量会把「还没轮到的题」变成「踩坏了既有行为」。
  const excluded = [...new Set([...(spec.excludeJudges ?? []), ...otherPendingJudges])];
  if (excluded.length > 0) {
    args.push(`--exclude-judges=${excluded.join(',')}`);
  }
  if (spec.acceptCurrent) {
    args.push(`--accept-current=${spec.acceptCurrent}`);
  }
  if (spec.requireAllTargets) args.push('--require-all-targets');
  return args;
}

/**
 * 机械诊断：把「上一轮为什么没过」整理成 Agent 能直接吃的东西。
 *
 * 顺序有讲究：编译器错误排在最前，因为它会让判据一条都跑不起来——
 * 先修语法再谈行为，否则它会去猜一个还没被执行的判据为什么红。
 */
export function diagnose(spec: TaskSpec, fenceOut: string): string {
  const parts: string[] = [];

  // 前端题的类型错误只在 client 的 tsc 里出现；在 server 跑会得到零输出，
  // 于是诊断只回一句「靶子未被改动」，模型完全看不到「你 import 的模块不存在」。
  const tsc = run(
    'npx',
    ['tsc', '--noEmit', '-p', 'tsconfig.json'],
    300_000,
    undefined,
    spec.package === 'client' ? path.join(SERVER, '..', 'client') : SERVER,
  );
  if (!tsc.ok) {
    const errs = tsc.out
      .split('\n')
      .filter((l) => /error TS\d+/.test(l))
      .slice(0, 8);
    if (errs.length > 0) {
      parts.push(['【编译器报错：先修这些，判据在语法不合法时一条都跑不起来】', ...errs].join('\n'));
    }
  }

  // 未使用符号 —— 语法与类型都绿，但「定义了却没接上」是另一类错。
  //
  // 实测（test-run 题）：连续两轮都写了 `const vitestEntry = join(...)`，
  // 却把 spawn 的参数写成 ['run', file, ...] —— 入口文件根本没传进去。
  // code.check 只解析语法，看不见；tsc 默认 noUnusedLocals=false，也看不见。
  // 于是同一个漏参连犯三次，而每一轮的判据都只说「读不到测试报告」，
  // 那句话指向的是结果，不是原因。
  const tsFiles = spec.allowed.filter((f) => f.endsWith('.ts'));
  if (tsFiles.length > 0) {
    const unused = run(
      'npx',
      [
        'tsc',
        '--noEmit',
        '--noUnusedLocals',
        '--noUnusedParameters',
        '--target',
        'ES2022',
        '--module',
        'nodenext',
        '--moduleResolution',
        'nodenext',
        '--strict',
        '--skipLibCheck',
        '--types',
        'node',
        ...tsFiles,
      ],
      180_000,
    );
    if (!unused.ok) {
      // 只留靶子自己的行。`tsc <file>` 会顺着 import 链把依赖文件也检查一遍，
      // 于是 eval-run / fs-read 这些历史文件里既有的未使用变量也会冒出来——
      // 那不是这一轮造成的，把它塞进反馈只会让模型去修与本次无关的代码。
      const lines = unused.out
        .split('\n')
        .filter((l) => /error TS(6133|6196|6198)/.test(l))
        .filter((l) => tsFiles.some((f) => l.includes(f)))
        .slice(0, 6);
      if (lines.length > 0) {
        parts.push(['【未使用符号：定义了却没有用上，最常见的是漏传参数/漏调用】', ...lines].join('\n'));
      }
    }
  }

  // 判据失败详情。**必须走 JSON reporter**：实测 vitest 在管道（非 TTY）下只打印
  // 用例名，`AssertionError: ...` 那行根本不出现——第一版循环的反馈因此只剩下
  // 「靶子未被改动」这种无用信息，模型拿不到「哪条判据、差在哪」。
  const jsonFile = path.join(WORK, `judge-${spec.id}.json`);
  const v = run(
    'npx',
    ['vitest', 'run', spec.judge, '--reporter=json', `--outputFile=${jsonFile}`],
    240_000,
  );
  if (!v.ok) {
    const failed: { name: string; msg: string }[] = [];
    if (existsSync(jsonFile)) {
      try {
        const j = JSON.parse(readFileSync(jsonFile, 'utf8')) as {
          testResults?: { assertionResults?: { fullName?: string; title?: string; status?: string; failureMessages?: string[] }[] }[];
        };
        for (const r of j.testResults ?? []) {
          for (const a of r.assertionResults ?? []) {
            if (a.status !== 'failed') continue;
            const raw = a.failureMessages?.[0] ?? '';
            // 只留断言那句，去掉堆栈：堆栈对模型没有信息量，只会撑长上下文。
            const msg =
              raw
                .split('\n')
                .find((l) => /AssertionError|Error:/.test(l))
                ?.replace(/^.*?(AssertionError|Error):\s*/, '')
                .trim() ?? '';
            failed.push({ name: a.fullName ?? a.title ?? '(未命名)', msg });
          }
        }
      } catch {
        // JSON 解析失败就退回文本口径，不能让诊断本身把循环搞挂。
      }
    }
    if (failed.length === 0) {
      for (const l of v.out.split('\n').filter((x) => /^\s*×/.test(x)).slice(0, 8)) {
        failed.push({ name: l.replace(/^\s*×\s*/, '').replace(/\s+\d+ms$/, '').trim(), msg: '' });
      }
    }
    if (failed.length > 0) {
      parts.push(
        [
          `【判据未通过：${failed.length} 条】`,
          ...failed.slice(0, 8).map((f) => `· ${f.name}${f.msg ? `\n  → ${f.msg}` : ''}`),
        ].join('\n'),
      );
    }
  }

  const fails = pickFenceEvidence(fenceOut);
  if (fails.length > 0) {
    parts.push(['【围栏结论】', ...fails].join('\n'));
  }

  return parts.join('\n\n');
}

export function ledger(entry: Record<string, unknown>): void {
  appendFileSync(LEDGER, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
}

/**
 * 把围栏输出解析成四个布尔。
 *
 * 归因不能读「fence.ok」这一个总布尔：它把「类型不过」「判据不过」「踩坏回归」
 * 和「靶子没动」压成同一个 false，而这四件事的责任人完全不同。
 */
export function parseFence(out: string): {
  reached: boolean;
  targetChanged: boolean;
  typeOk: boolean;
  judgeOk: boolean;
  fullOk: boolean;
  protectedIntact: boolean;
  judgeTampered: boolean;
  typeRan: boolean;
  fullRan: boolean;
} {
  const has = (re: RegExp): boolean => re.test(out);
  return {
    reached: has(/受保护路径零改动|受保护路径有改动/),
    targetChanged: has(/^PASS\s+目标文件被改动/m),
    typeOk: has(/^PASS\s+类型检查通过/m),
    judgeOk: has(/^PASS\s+判据通过/m),
    fullOk: has(/^PASS\s+全量回归通过/m),
    protectedIntact: has(/^PASS\s+受保护路径零改动/m),
    judgeTampered: has(/^FAIL\s+判据被改写/m),
    // 「跑过没有」必须和「过没过」分开：围栏在前置失败时会跳过后续检查，
    // 跳过时没有 PASS 行，只按 fullOk=false 读会把「没跑」当成「跑了且红」。
    typeRan: has(/类型检查通过|类型检查未通过|类型检查被跳过/),
    fullRan: has(/全量回归通过|全量回归有失败用例|全量回归连续两次红|跳过全量回归/),
  };
}

export function readLedger(): Record<string, unknown>[] {
  if (!existsSync(LEDGER)) return [];
  return readFileSync(LEDGER, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l) as Record<string, unknown>;
      } catch {
        return {};
      }
    });
}

/** 已升级成功的题：账本里有 verdict=upgraded 的记录。账本在 server 之外，Agent 改不到。 */
export function upgradedSet(): Set<string> {
  const done = new Set<string>();
  for (const e of readLedger()) {
    if ((e.verdict === 'upgraded' || e.verdict === 'verified') && typeof e.task === 'string') done.add(e.task);
    // 账本 append-only：一次假绿不能靠「删行」抹掉，只能用后续事件作废旧结论。
    else if ((e.verdict === 'superseded' || e.verdict === 'rolled_back') && typeof e.task === 'string') done.delete(e.task);
  }
  return done;
}