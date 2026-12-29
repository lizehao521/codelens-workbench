// 轮 73 · CLI 入口：node node_modules/tsx/dist/cli.mjs scripts/studio-demo.ts --input <md> --out <dir>
// 确定性模板引擎演示：零网络、零模型调用、零随机数。

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { runAndWrite } from '../src/services/studio/studio.pipeline.js';

function argOf(argv: string[], name: string): string | undefined {
  const idx = argv.indexOf(`--${name}`);
  if (idx >= 0 && idx + 1 < argv.length) return argv[idx + 1];
  const pref = argv.find((a) => a.startsWith(`--${name}=`));
  return pref ? pref.slice(name.length + 3) : undefined;
}

function main(): number {
  const argv = process.argv.slice(2);
  const input = argOf(argv, 'input');
  const out = argOf(argv, 'out');
  if (!input || !out) {
    console.error('用法: tsx scripts/studio-demo.ts --input <需求md路径> --out <产物目录>');
    return 1;
  }

  let md: string;
  try {
    md = readFileSync(resolve(input), 'utf8');
  } catch (e) {
    console.error(`[ERR] 读不到输入文件 ${input}: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }

  const outDir = resolve(out);
  try {
    const { result, report } = runAndWrite(md, outDir);
    console.log(`[studio-demo] 输入: ${input}`);
    console.log(`[studio-demo] 输出目录: ${outDir}`);
    console.log(`[studio-demo] 引擎: 确定性模板（零网络 / 零模型 / 零随机数）`);
    console.log(`[studio-demo] 识别字段 ${result.intake.fields.length} 个，缺失 ${result.intake.missingKeys.length} 项`);
    console.log(`[studio-demo] 创意方向 ${result.strategy.directions.length} 个，文案模块 ${result.copy.modules.length} 个，幻灯片 ${result.slides.length} 页`);
    for (const f of report.files) {
      console.log(`  ${f.path}  ${f.bytes} bytes`);
    }
    for (const t of result.timing) {
      console.log(`  [timing] ${t.stage}: ${t.ms} ms`);
    }
    console.log(`[studio-demo] total: ${result.totalMs} ms（毫秒级模板拼装，不代表真实模型生成耗时）`);
    console.log('[studio-demo] OK exit 0');
    return 0;
  } catch (e) {
    console.error(`[ERR] 流水线失败: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

process.exitCode = main();