import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), '..');
const out = [];

// [R83-C2] 已删 config.openRouterApiKey 的引用是否清完
{
  const hits = [];
  const walk = (dir) => {
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.name === 'node_modules' || e.name === '.git' || e.name === 'dist') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!/\.(ts|tsx|mjs|js|cjs)$/.test(e.name)) continue;
      let src; try { src = fs.readFileSync(p, 'utf8'); } catch { continue; }
      src.split('\n').forEach((ln, i) => {
        if (ln.includes('openRouterApiKey')) hits.push(path.relative(ROOT, p) + ':' + (i + 1));
      });
    }
  };
  for (const d of ['server', 'scripts', 'client']) walk(path.join(ROOT, d));
  out.push('[R83-C2] openRouterApiKey 命中 ' + hits.length + ' 处 -> ' + hits.join(' | '));
}

// [R84-C1] ToolErrorKind 枚举值数
{
  out.push('[R84-C1] 见 ToolErrorKind 定义扫描');
  const walk = (dir) => {
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!e.name.endsWith('.ts')) continue;
      const s = fs.readFileSync(p, 'utf8');
      const m = s.match(/ToolErrorKind\s*=\s*([\s\S]{0,900}?);/);
      if (m) out.push('[R84-C1] ' + path.relative(ROOT, p) + ' :: ' + m[1].replace(/\s+/g, ' ').slice(0, 600));
    }
  };
  walk(path.join(ROOT, 'server/src'));
}

// [R87-C2] 关键路径六环节 smoke 证据
{
  const t = path.join(ROOT, 'server/tests');
  const files = fs.readdirSync(t).filter((f) => f.endsWith('.test.ts'));
  const smoke = files.filter((f) => /smoke/i.test(f));
  const judge = files.filter((f) => /judge/i.test(f));
  out.push('[R87-C2] tests 顶层 .test.ts ' + files.length + ' 个；smoke 名 ' + smoke.length + ' -> ' + smoke.join(', '));
  out.push('[R87-C2] judge 名 ' + judge.length + ' -> ' + judge.join(', '));
}

// [R87-C3]/[R88-C1] 工作区非白名单脏文件
{
  const back = path.join(ROOT, '.self-upgrade/backlog.json');
  out.push('[R87-C3] backlog.json 存在 ' + fs.existsSync(back) + ' mtime ' +
    (fs.existsSync(back) ? fs.statSync(back).mtime.toISOString() : '-'));
  out.push('[R87-C3] studio 目录存在 ' + fs.existsSync(path.join(ROOT, 'server/tests/studio')));
}

console.log(out.join('\n'));
