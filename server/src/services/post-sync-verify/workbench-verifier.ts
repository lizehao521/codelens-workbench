/**
 * post-sync-verify 组件推演工作台验证器。
 *
 * 核查五项工程要素的存在性（不重跑测试，只核查文件/目录/配置存在性）：
 *   1. React 19+Vite 6+TS 前端：codelens-evolution-workbench/client/ 目录 + package.json 依赖版本
 *   2. Express 4+node:sqlite 后端：codelens-evolution-workbench/server/ 目录 + 依赖
 *   3. 六视图+OpsConsole：前端视图组件文件存在
 *   4. 10 个 /api/ops/* 端点：后端路由文件 + 端点定义
 *   5. 26 份裁决产物数据源：docs/audit/codelens-rsi-loop/ 下数据源文件数
 *
 * 每项输出 VerificationRecord（结论二值 + 实证路径）。
 * 路径经 resolveInSandboxAsync(forWrite=false) 解析。
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { resolveInSandboxAsync } from '../../tools/builtin/path-jail.js';
import { AppError } from '../../utils/errors.js';
import type { CompletedItem, VerificationRecord, CheckerContext } from './types.js';
import { resolveRepoRoot } from './repo-layout.js';

/** 推演工作台根目录（相对 sandbox root）。 */
const WORKBENCH_DIR = 'codelens-evolution-workbench';
/** 前端目录。 */
const CLIENT_DIR = path.join(WORKBENCH_DIR, 'client');
/** 后端目录。 */
const SERVER_DIR = path.join(WORKBENCH_DIR, 'server');
/** 前端源码目录。 */
const CLIENT_SRC_DIR = path.join(CLIENT_DIR, 'src');
/** 后端源码目录。 */
const SERVER_SRC_DIR = path.join(SERVER_DIR, 'src');
/** 裁决产物数据源目录。 */
const AUDIT_DIR = path.join('docs', 'audit', 'codelens-rsi-loop');

/** 六视图 + OpsConsole 视图组件文件。 */
const VIEW_COMPONENTS = [
  'Dashboard.tsx',
  'Timeline.tsx',
  'DuelBoard.tsx',
  'ProbePipeline.tsx',
  'OpsConsole.tsx',
  'DecisionsView.tsx',
  'RoundDetail.tsx',
] as const;

/** 后端路由文件。 */
const OPS_ROUTER_FILE = path.join(SERVER_SRC_DIR, 'ops-router.ts');

/**
 * 期望的 10 个 /api/ops/* 端点（裸路径形态，对齐 ops-router.ts 真实注册；
 * 带 `/api/ops` 挂载前缀注册的路径归一化后同样命中）。
 */
const EXPECTED_OPS_ENDPOINTS: readonly string[] = [
  '/agent-runs',
  '/pipeline-events',
  '/candidates',
  '/health',
  '/parse-verdict',
  '/import-verdict',
  '/build-taskbook',
  '/dispatch-preview',
  '/candidates/:id/status',
  '/reseed',
];

/**
 * 去掉注释后再统计路由，避免文档注释里的 `/api/ops/*` 被当成真实端点（H）。
 * 只处理整行双斜杠注释与块注释；`[^:]` 前置防止误伤字符串里的协议冒号斜杠。
 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/** 构建一条 VerificationRecord。 */
function makeRecord(
  编号: string,
  conclusion: '验证通过' | '待验证',
  备注: string,
  实证路径: string,
): VerificationRecord {
  return {
    编号,
    结论: conclusion,
    时间戳: new Date().toISOString(),
    范围: '全部',
    备注,
    实证路径,
  };
}

/**
 * 解析依赖版本串的主版本号。
 * 支持 `^19.0.0` / `~4.21.2` / `>=6.0.0` / `19.2.0` / `v4.21.2`（含预发布后缀）；
 * 非版本串（`latest` / 空串 / `workspace:*` / npm 别名 `npm:pkg@19` / 区间 `>=4 <5` / 通配 `*`、`19.x`）
 * 一律返回 null —— 不猜测，交回判据降级「待验证」。
 * R8-NEW-4：fail-safe 边界已用负例锁死（别名可能指向别的包、区间交集难无损判定 → 宁可不判不假绿）。
 * R7·R6-NEW-1：旧实现 startsWith('19') 对真实工作台 `^19.0.0` 恒 false（假红）。
 */
function parseMajor(spec: string): number | null {
  const m = spec.trim().match(/^(?:[\^~=]|>=?)?\s*v?(\d+)(?:\.\d+)*(?:-[0-9A-Za-z.-]+)?$/);
  if (!m) return null;
  const major = Number(m[1]);
  return Number.isInteger(major) ? major : null;
}

/** 核查前端：React 19+Vite 6+TS。 */
function checkFrontend(root: string): VerificationRecord {
  const clientDir = path.join(root, CLIENT_DIR);
  const pkgFile = path.join(clientDir, 'package.json');
  const srcDir = path.join(root, CLIENT_SRC_DIR);
  const dirExists = existsSync(clientDir);
  let pkgOk = false;
  if (existsSync(pkgFile)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgFile, 'utf-8')) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      const react = deps['react'] ?? '';
      const vite = deps['vite'] ?? '';
      // 主版本号比对（semver 串允许 ^/~/>=/v 前缀），不是字符串前缀匹配。
      pkgOk = parseMajor(react) === 19 && parseMajor(vite) === 6;
    } catch {
      pkgOk = false;
    }
  }
  const srcExists = existsSync(srcDir);
  const conclusion = dirExists && pkgOk && srcExists ? '验证通过' : '待验证';
  const remark = conclusion === '验证通过' ? '无' : `目录存在=${dirExists}, 依赖版本OK=${pkgOk}, src存在=${srcExists}`;
  return makeRecord('已完成-工作台-前端', conclusion, remark, clientDir);
}

/** 核查后端：Express 4+node:sqlite。 */
function checkBackend(root: string): VerificationRecord {
  const serverDir = path.join(root, SERVER_DIR);
  const pkgFile = path.join(serverDir, 'package.json');
  const srcDir = path.join(root, SERVER_SRC_DIR);
  const dirExists = existsSync(serverDir);
  let pkgOk = false;
  if (existsSync(pkgFile)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgFile, 'utf-8')) as { dependencies?: Record<string, string> };
      const express = pkg.dependencies?.['express'] ?? '';
      // R7·R6-NEW-1：主版本号比对（真实 workbench 是 `^4.21.2`，startsWith('4') 恒 false）。
      pkgOk = parseMajor(express) === 4;
    } catch {
      pkgOk = false;
    }
  }
  // node:sqlite 核查：后端源码含 node:sqlite 引用
  let usesNodeSqlite = false;
  if (existsSync(srcDir)) {
    try {
      const entries = readdirSync(srcDir);
      for (const entry of entries) {
        if (entry.endsWith('.ts')) {
          const content = readFileSync(path.join(srcDir, entry), 'utf-8');
          if (content.includes('node:sqlite')) {
            usesNodeSqlite = true;
            break;
          }
        }
      }
    } catch (err) {
      // 读失败跳过
      console.debug('[workbench-verifier] 读取目录/文件失败，跳过:', err instanceof Error ? err.message : String(err));
    }
  }
  const conclusion = dirExists && pkgOk && usesNodeSqlite ? '验证通过' : '待验证';
  const remark = conclusion === '验证通过' ? '无' : `目录存在=${dirExists}, express4=${pkgOk}, node:sqlite=${usesNodeSqlite}`;
  return makeRecord('已完成-工作台-后端', conclusion, remark, serverDir);
}

/** 核查六视图+OpsConsole 视图组件。 */
function checkViews(root: string): VerificationRecord {
  const srcDir = path.join(root, CLIENT_SRC_DIR);
  const componentsDir = path.join(srcDir, 'components');
  // R8-NEW-5：按「唯一视图名命中」计数（同一文件名出现在两个目录也只算 1 个）。
  // 旧实现按出现次数累加：重复副本会把 found 顶到 8 > total=7 → 假红「待验证」。
  const present = new Set<string>();
  for (const dir of [srcDir, componentsDir]) {
    if (!existsSync(dir)) continue;
    try {
      const files = readdirSync(dir);
      for (const vc of VIEW_COMPONENTS) {
        if (files.includes(vc)) present.add(vc);
      }
    } catch (err) {
      // 读失败跳过
      console.debug('[workbench-verifier] 读取目录/文件失败，跳过:', err instanceof Error ? err.message : String(err));
    }
  }
  const found = present.size;
  const total = VIEW_COMPONENTS.length;
  const conclusion = found === total ? '验证通过' : '待验证';
  const remark = conclusion === '验证通过' ? '无' : `视图组件 ${found}/${total}`;
  return makeRecord('已完成-工作台-视图', conclusion, remark, srcDir);
}

/**
 * 核查 10 个 /api/ops/* 端点。
 *
 * H：旧实现数源码里 '/api/ops/' 裸字符串，注释里写的端点也算数 —— 路由只在注释里
 * 就能判「验证通过」。这里先剥离注释，再解析 Router 实例上的 .get/.post/... 真实
 * 注册调用，只认字符串字面量路径；解析不到就停在「待验证」，不冒充已验证。
 *
 * R6-C12：路径判据 = 必须是 `/api/ops/*`（兼容挂在 `/api/ops` 下的裸路径），
 * 且与期望端点集合逐一比对（不再用 `>= 10` 计数阈值——10 个非 ops 路径也能凑数）。
 */
function checkEndpoints(root: string): VerificationRecord {
  const routerFile = path.join(root, OPS_ROUTER_FILE);
  const exists = existsSync(routerFile);
  const registered = new Set<string>();
  if (exists) {
    try {
      const code = stripComments(readFileSync(routerFile, 'utf-8'));
      const registration = /\.\s*(?:get|post|put|patch|delete|all)\s*\(\s*(['"`])([^'"`]+)\1\s*,/g;
      let m: RegExpExecArray | null;
      while ((m = registration.exec(code)) !== null) {
        const p = m[2]!;
        // 路径必须以 '/' 开头：'/api/ops/x' 为全前缀形态，'/x' 为挂在 /api/ops 下的裸路径形态
        if (!p.startsWith('/')) continue;
        const normalized = p.startsWith('/api/ops/') ? p.slice('/api/ops'.length) : p;
        registered.add(normalized);
      }
    } catch {
      registered.clear();
    }
  }
  const missing = EXPECTED_OPS_ENDPOINTS.filter((e) => !registered.has(e));
  const matched = EXPECTED_OPS_ENDPOINTS.length - missing.length;
  const conclusion = exists && missing.length === 0 ? '验证通过' : '待验证';
  const remark = conclusion === '验证通过'
    ? `解析到 ${matched}/${EXPECTED_OPS_ENDPOINTS.length} 个 /api/ops/* 期望端点（已剔除注释）`
    : `路由文件存在=${exists}, 命中期望端点=${matched}/${EXPECTED_OPS_ENDPOINTS.length}` +
      `${missing.length > 0 ? `, 缺失: ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''}` : ''}`;
  return makeRecord('已完成-工作台-端点', conclusion, remark, routerFile);
}

/** 核查 26 份裁决产物数据源。 */
function checkDataSources(root: string): VerificationRecord {
  const auditDir = path.join(root, AUDIT_DIR);
  let count = 0;
  if (existsSync(auditDir)) {
    try {
      const entries = readdirSync(auditDir);
      count = entries.filter((f) => f.endsWith('.md') || f.endsWith('.mts') || f.endsWith('.mjs')).length;
    } catch {
      count = 0;
    }
  }
  const conclusion = count >= 26 ? '验证通过' : '待验证';
  const remark = conclusion === '验证通过' ? '无' : `数据源文件数=${count}`;
  return makeRecord('已完成-工作台-数据源', conclusion, remark, auditDir);
}

/**
 * 推演工作台验证器。核查五项工程要素的存在性。
 *
 * @param items 推演工作台类已完成项（来自解析器）
 * @param ctx 检查器上下文
 * @returns 五条 VerificationRecord
 */
export async function checkWorkbench(
  items: readonly CompletedItem[],
  ctx: CheckerContext,
): Promise<readonly VerificationRecord[]> {
  // 路径解析（只读 forWrite=false）
  const jail = await resolveInSandboxAsync(ctx.sandboxRoot, '.', false, undefined, ctx.allowedDirs ? [...ctx.allowedDirs] : undefined);
  if (!jail.ok) {
    throw new AppError('REPORT_PARSE_FAILED', `REPORT_PARSE_FAILED: sandbox 路径解析失败: ${jail.message}`);
  }
  // R6-C15：统一经 resolveRepoRoot 归一化（sandboxRoot 可能是仓库根或其 server 目录）
  const root = resolveRepoRoot(jail.absolutePath);

  // items 未直接用于核查（五要素核查基于仓库实证存在性），但保留形参以匹配接口
  void items;

  const records: VerificationRecord[] = [];
  records.push(checkFrontend(root));
  records.push(checkBackend(root));
  records.push(checkViews(root));
  records.push(checkEndpoints(root));
  records.push(checkDataSources(root));
  return records;
}
