/** 红线核查：受保护对象存在性 + 内容哈希比对（从 baseline-verifier 拆出，保持单一职责）。 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { sha256Hex } from '../../utils/hash.js';
import type { VerificationRecord } from './types.js';
import { resolveRepoRoot } from './repo-layout.js';

/**
 * 核查红线保护对象未被本流程修改。
 *
 * H：旧实现只查「文件在不在」就写「验证通过」，文件被篡改照样绿灯。
 * 这里优先读 .self-upgrade/baseline.json 的 protected 哈希清单（复用 sha256Hex），
 * 逐文件算 sha256 比对；没有可用基线、或哈希不一致，一律降级为「待验证」并写清原因。
 * 存在性只作为前置条件，绝不单独冒充「验证通过」。
 */
export function checkRedline(sandboxRoot: string): VerificationRecord {
  // R6-C15：统一经 resolveRepoRoot 归一化为仓库根（不再各自猜「上一级」）
  const root = resolveRepoRoot(sandboxRoot);
  const testsDir = path.join(root, 'tests');
  const tasksJson = path.join(root, 'tasks.json');
  const ciRuler = path.join(root, 'scripts', 'file-size-baseline.json');
  const exists = {
    tests: existsSync(testsDir),
    tasks: existsSync(tasksJson),
    ciRuler: existsSync(ciRuler),
  };

  // R6-C15：基线清单只在「仓库根/.self-upgrade/baseline.json」这一处探测（单一布局）
  const baselinePathCandidate = path.join(root, '.self-upgrade', 'baseline.json');
  let baselinePath: string | null = null;
  let protectedHashes: Record<string, string> | null = null;
  if (existsSync(baselinePathCandidate)) {
    try {
      const parsed = JSON.parse(readFileSync(baselinePathCandidate, 'utf8')) as { protected?: unknown };
      if (parsed && typeof parsed.protected === 'object' && parsed.protected !== null) {
        baselinePath = baselinePathCandidate;
        protectedHashes = parsed.protected as Record<string, string>;
      }
    } catch (err) {
      // 基线损坏按「拿不到基线」处理，下面如实降级为待验证
      console.debug('[redline-verifier] 基线读取失败，按拿不到基线处理:', err instanceof Error ? err.message : String(err));
    }
  }

  const mismatches: string[] = [];
  let compared = 0;
  if (protectedHashes) {
    for (const [rel, expected] of Object.entries(protectedHashes)) {
      if (typeof expected !== 'string' || !/^[a-f0-9]{64}$/i.test(expected)) continue;
      // 基线里的相对路径在 server 根下；仓库根（归一化后）下兼容两种落点。
      const abs = [path.resolve(root, rel), path.resolve(root, 'server', rel)].find((p) => existsSync(p));
      if (!abs) {
        mismatches.push(`${rel}(文件缺失)`);
        continue;
      }
      try {
        const digest = sha256Hex(readFileSync(abs, 'utf8'));
        compared += 1;
        if (digest !== expected) mismatches.push(rel);
      } catch {
        mismatches.push(`${rel}(读取失败)`);
      }
    }
  }

  let conclusion: '验证通过' | '待验证';
  let remark: string;
  if (!exists.tests || !exists.tasks || !exists.ciRuler) {
    conclusion = '待验证';
    remark = `tests存在=${exists.tests}, tasks.json存在=${exists.tasks}, CI判据尺子存在=${exists.ciRuler}`;
  } else if (!baselinePath || compared === 0) {
    conclusion = '待验证';
    remark = '三项红线对象均存在，但未找到可用的哈希基线，仅确认存在、未做内容比对';
  } else if (mismatches.length > 0) {
    conclusion = '待验证';
    remark = `哈希比对 ${compared} 项，其中 ${mismatches.length} 项与基线不符：${mismatches.slice(0, 5).join(', ')}${mismatches.length > 5 ? '…' : ''}`;
  } else {
    conclusion = '验证通过';
    remark = `哈希比对一致：${compared}/${compared} 项与基线相符（${baselinePath}）`;
  }
  return {
    编号: '已完成-基线-红线',
    结论: conclusion,
    时间戳: new Date().toISOString(),
    范围: '全部',
    备注: remark,
    实证路径: testsDir,
  };
}
