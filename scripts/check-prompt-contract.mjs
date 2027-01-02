#!/usr/bin/env node
/**
 * 提示词契约机检（v5.3 · 条款可判）· 只读。
 * 把 v5.3 提示词的条款编码成 12 条机检（版本 / 指针 / 阈值唯一 / 软收敛字段 / 读数对源…）。
 * 用法：node scripts/check-prompt-contract.mjs --file=<v5.3.md> [--json] [--out=<path>]
 * 退出码：0 全 PASS；1 有 FAIL；2 参数缺失。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPromptV53 } from './lib/prompt-contract.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k) => {
  const hit = process.argv.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.slice(k.length + 3) : '';
};

const file = arg('file');
if (!file) {
  console.error('用法: node scripts/check-prompt-contract.mjs --file=<path-to-v5.3.md> [--json] [--out=<path>]');
  process.exit(2);
}
const abs = path.resolve(file);
const text = fs.readFileSync(abs, 'utf8');
const res = checkPromptV53(text, ROOT);

if (process.argv.includes('--json')) {
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
} else {
  console.log(`提示词契约检查 · ${res.contract.source.title}`);
  console.log(`file: ${abs} | sha256-12: ${res.contract.source.sha12} | 行 ${res.contract.source.lines} | 字节 ${Buffer.byteLength(text, 'utf8')}`);
  for (const c of res.checks) console.log(`${c.ok ? '[PASS]' : '[FAIL]'} ${c.id} — ${c.detail}`);
  console.log(res.ok ? `PASS ${res.checks.length}/${res.checks.length}` : `FAIL ${res.checks.filter((x) => !x.ok).length}/${res.checks.length}`);
}

const out = arg('out');
if (out) {
  const payload = {
    checkedAt: new Date().toISOString(),
    file: abs,
    sha256_12: res.contract.source.sha12,
    ok: res.ok,
    checks: res.checks,
    contract: res.contract,
  };
  fs.writeFileSync(path.resolve(out), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  console.log(`-> ${out}`);
}
process.exit(res.ok ? 0 : 1);
