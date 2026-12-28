import fs from 'node:fs';
const j = JSON.parse(fs.readFileSync('server/docs/review/_r122_full_vitest.json', 'utf8'));
const failed = new Set();
for (const r of j.testResults || []) {
  if (r.status === 'failed') failed.add(r.name.replace(/.*codelens-workbench./, ''));
}
// 本轮改动/新增文件
const touched = [
  'server/src/services/mcp/mcp-path-discipline.ts',
  'server/src/services/mcp/mcp-manager.service.ts',
  'server/tests/mcp-path-discipline.test.ts',
];
console.log('本轮新增 mcp-path-discipline 是否出现在失败文件里:',
  [...failed].some(f => f.includes('mcp-path-discipline')));
console.log('mcp-manager 相关失败:', [...failed].filter(f => f.includes('mcp-manager')));
console.log('mcp 相关失败总数:', [...failed].filter(f => /mcp/i.test(f)).length);
console.log('本轮新测是否通过:', !failed.has('server/tests/mcp-path-discipline.test.ts'));
