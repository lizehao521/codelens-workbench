/**
 * 轮 96 收尾清理 · 删掉本轮在 codelens-run/backups/ 下的临时副本
 * （仓库内临时副本只用于还原路径，不作为交付物）
 */
import { existsSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const DIR = path.join(ROOT, 'codelens-run/backups');

if (!existsSync(DIR)) {
  console.log('backups 目录不存在，跳过');
} else {
  const names = readdirSync(DIR).filter((n) => /r96/.test(n));
  console.log('本轮临时副本:', names.join(', ') || '无');
  for (const n of names) rmSync(path.join(DIR, n), { force: true });
  console.log('已清理:', names.length, '个');
}
