import fs from 'node:fs';
const j = JSON.parse(fs.readFileSync('server/self-upgrade/backlog.json', 'utf8'));
const it = j.items.find(i => i.id === 'mcp-config-absolute-path-drift');
console.log(JSON.stringify(it, null, 2));
