/**
 * R118 探针 5：check-defects D6 的 FAIL 是否为本轮引入。
 * 查：本地 tag 是否缺失（既有问题），以及 R117 记录里是否已登记同一读数。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');

const tags = execFileSync('git', ['tag'], { encoding: 'utf8', cwd: ROOT })
  .split('\n')
  .filter(Boolean);

const r117 = readFileSync(path.join(ROOT, 'docs', 'review', 'round117-rsi-round.md'), 'utf8');

console.log(
  JSON.stringify(
    {
      tagCount: tags.length,
      sampleTags: tags.slice(0, 5),
      hasV2801: tags.includes('v2.80.1'),
      r117MentionsCheckDefects: /check-defects/.test(r117),
      r117MentionsD6: /D6/.test(r117),
      r117MentionsShallowTag: /浅克隆|本地无此 tag|tag/.test(r117),
    },
    null,
    2,
  ),
);
