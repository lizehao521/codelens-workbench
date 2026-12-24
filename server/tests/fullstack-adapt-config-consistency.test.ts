/**
 * 轮 19 · R19-C3 判据：config-consistency 的 package.json 依赖比对必须是**交集**口径。
 *
 * 现状（改前）：用并集逐键比 `fv !== bv` → 只在单侧存在的依赖被报成
 * 「共同依赖 X 版本不一致：前端 18.0.0 / 后端 缺失」（误报，与 dependency-alignment 口径矛盾）。
 * 目标：交集比版本（共同依赖版本不一致才报）；单侧缺失不在本维度报（归 dependency-alignment）。
 */
import { describe, expect, it } from 'vitest';
import { checkConfigConsistency } from '../src/services/fullstack-adapt/dimension-checkers/config-consistency.checker.js';
import { loadAdaptConfig } from '../src/services/fullstack-adapt/config.js';
import type { ScannedFile } from '../src/services/fullstack-adapt/adapt-file-scanner.js';

const config = loadAdaptConfig({});

function file(relativePath: string, layer: '前端层' | '后端层', content: string): ScannedFile {
  return {
    relativePath, absolutePath: relativePath, layer,
    extension: relativePath.slice(relativePath.lastIndexOf('.')),
    size: content.length, content,
  };
}

describe('R19-C3 · 共同依赖口径 = 交集', () => {
  it('单侧依赖（react 仅前端 / express 仅后端）不得误报为「共同依赖版本不一致」', () => {
    const files: ScannedFile[] = [
      file('client/package.json', '前端层', JSON.stringify({ dependencies: { react: '18.0.0' } })),
      file('server/package.json', '后端层', JSON.stringify({ dependencies: { express: '4.0.0' } })),
    ];
    const changes = checkConfigConsistency(files, config);
    const pkg = changes.filter((c) => c.description.includes('共同依赖'));
    expect(pkg).toHaveLength(0);
  });

  it('交集（共同依赖）版本不一致仍要报', () => {
    const files: ScannedFile[] = [
      file('client/package.json', '前端层', JSON.stringify({ dependencies: { react: '18.0.0', zod: '3.0.0' } })),
      file('server/package.json', '后端层', JSON.stringify({ dependencies: { react: '19.0.0', zod: '3.0.0' } })),
    ];
    const changes = checkConfigConsistency(files, config);
    const pkg = changes.filter((c) => c.description.includes('共同依赖'));
    expect(pkg).toHaveLength(1);
    expect(pkg[0]!.description).toContain('react');
    expect(pkg[0]!.description).toContain('18.0.0');
    expect(pkg[0]!.description).toContain('19.0.0');
  });

  it('共同依赖版本一致 → 无变更（单侧多余依赖也不误报）', () => {
    const files: ScannedFile[] = [
      file('client/package.json', '前端层', JSON.stringify({ dependencies: { react: '18.0.0', vite: '5.0.0' } })),
      file('server/package.json', '后端层', JSON.stringify({ dependencies: { react: '18.0.0', express: '4.0.0' } })),
    ];
    expect(checkConfigConsistency(files, config)).toHaveLength(0);
  });
});
