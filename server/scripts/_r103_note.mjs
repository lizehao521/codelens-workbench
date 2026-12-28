import fs from 'node:fs';
const p = 'docs/review/metrics-log.jsonl';
const lines = fs.readFileSync(p, 'utf8').split('\n');
const row = JSON.parse(lines[0]);
row.note = '轮 103 统一口径（R100-C3）：value 与 value-check.json project.主动自用频次 统一为「无观测」（本仓无本人交互埋点，窗口内真实自用次数不可观测；原 manual value=1 且 note 自述真实自用=0 属口径漂移）。轮 100 重登（R100-C1）：原 basis=telemetry 的 evidence_cmd 读 server/data/codelens.db（gitignore 本地库，CI 必 ENOENT）且全表 count 与 value 不符，已改 manual 只读前缀口径；维持 basis=manual 与只读 evidence_cmd 不变，manual 契约（evidence_cmd 非空只读前缀 + sample_rows≥1）未放宽。';
lines[0] = JSON.stringify(row);
fs.writeFileSync(p, lines.join('\n'));
