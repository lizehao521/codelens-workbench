/**
 * R119 探针 8：判定「CI 可达性」的准确口径 —— 我的判据应该断言什么。
 *
 * 候选接入点（都是 CI 里真跑的）：
 *   - ci.yml:278 `npm run test:unit`（server 单元测试，含 tests/**）
 *   - ci.yml:389 `npm run test:ci-guards`（candidates 通道）
 *   - ci.yml:382-386 一组 check:*（suite-floor / task-metadata / tool-contract / runtime-view / terminal-returns）
 *   - ci.yml:237-239 一组 node scripts（file-size / arch-drift / eval-config）
 *
 * 结论：只要守卫被 tests/** 里的判据真 spawn（且 tests/** 在 test:unit 里），
 * 那么「守卫在 CI 里被执行」成立 —— 不是必须写在 ci.yml 的 run 里。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const ci = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
const vitestCfg = readFileSync(join(ROOT, 'server', 'vitest.config.ts'), 'utf8');

console.log('ci.yml 里 test:unit 的调用 =>', ci.includes('npm run test:unit'));
console.log('server/vitest.config.ts 的 include =>');
console.log(vitestCfg.split('\n').filter((l) => /include|exclude/.test(l)).join('\n'));

console.log('\n—— 判定口径 ——');
console.log('CI 可达通道 A：ci.yml `npm run test:unit` → server vitest → tests/** → 判据 spawn 守卫');
console.log('CI 可达通道 B：ci.yml 直接 run 某条命令（本守卫目前没有）');
console.log('\n结论：把「守卫必须出现在 ci.yml 文本里」当判据是错的口径——');
console.log('      正确的口径是「CI 可达通道里存在一个真 spawn 守卫的执行者」。');
