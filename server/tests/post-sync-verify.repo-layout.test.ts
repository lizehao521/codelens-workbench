/**
 * post-sync-verify 布局解析器测试（轮 6 · R6-C15 · 裸奔#8 + 空转#5）。
 *
 * R6-C15：抽出唯一 resolveRepoRoot(sandboxRoot) 布局解析器（探测 server/、tests/、
 * scripts/ 组合并缓存）；全部检查器与 trackUncompleted(items, ctx) 统一消费
 * ctx.sandboxRoot；本组件不再读取 process.cwd()。
 */
import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveRepoRoot } from '../src/services/post-sync-verify/repo-layout.js';
import { trackUncompleted } from '../src/services/post-sync-verify/tracker.js';
import type { UncompletedItem } from '../src/services/post-sync-verify/types.js';

const COMPONENT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/services/post-sync-verify');
const SERVER_DIR = process.cwd();
const REPO_ROOT = path.basename(SERVER_DIR) === 'server' ? path.dirname(SERVER_DIR) : SERVER_DIR;

describe('R6-C15 resolveRepoRoot 单一布局解析器', () => {
  it('仓库根 → 原样返回', () => {
    expect(resolveRepoRoot(REPO_ROOT)).toBe(REPO_ROOT);
  });

  it('server 目录（本仓库 cwd）→ 归一化到仓库根', () => {
    expect(path.basename(SERVER_DIR)).toBe('server');
    expect(resolveRepoRoot(SERVER_DIR)).toBe(REPO_ROOT);
  });

  it('空沙箱（无 server/ 也无 tests/+scripts/）→ 原样返回，不猜', () => {
    const empty = mkdtempSync(path.join(tmpdir(), 'codelens-verify-layout-empty-'));
    try {
      expect(resolveRepoRoot(empty)).toBe(empty);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });

  it('合成仓库布局：<root>/server → 归一化到 <root>；<root> 自身原样', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'codelens-verify-layout-synth-'));
    try {
      mkdirSync(path.join(root, 'server'), { recursive: true });
      expect(resolveRepoRoot(root)).toBe(root);
      expect(resolveRepoRoot(path.join(root, 'server'))).toBe(root);
      // 重复调用（缓存命中）结果稳定
      expect(resolveRepoRoot(path.join(root, 'server'))).toBe(root);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('R6-C15 tracker 消费 ctx.sandboxRoot（不再挂 process.cwd()）', () => {
  const ITEM: UncompletedItem = { category: '未promote候选', rawText: '`a121-monotonic-accept.candidate.ts` 待授权', sectionRef: '3.1' };

  it('sandboxRoot=仓库根 → 候选文件找到（阻塞原因=无）', () => {
    const r = trackUncompleted([ITEM], { sandboxRoot: REPO_ROOT })[0]!;
    expect(r.阻塞原因).toBe('无');
  });

  it('sandboxRoot=空沙箱 → 同一份报告结论随 sandboxRoot 变化（文件找不到）', () => {
    const empty = mkdtempSync(path.join(tmpdir(), 'codelens-verify-layout-empty-'));
    try {
      const r = trackUncompleted([ITEM], { sandboxRoot: empty })[0]!;
      expect(r.阻塞原因).toBe('文件未在 candidates/ 目录找到: a121-monotonic-accept.candidate.ts');
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });

  it('本组件源码不再出现 process.cwd()（grep 判据=0，注释不计）', () => {
    const hits: string[] = [];
    for (const f of readdirSync(COMPONENT_DIR)) {
      if (!f.endsWith('.ts')) continue;
      const content = readFileSync(path.join(COMPONENT_DIR, f), 'utf-8');
      for (const line of content.split('\n')) {
        const trimmed = line.trim();
        if (trimmed.startsWith('*') || trimmed.startsWith('//') || trimmed.startsWith('/*')) continue;
        if (trimmed.includes('process.cwd(')) hits.push(`${f}: ${trimmed}`);
      }
    }
    expect(hits).toEqual([]);
  });
});
