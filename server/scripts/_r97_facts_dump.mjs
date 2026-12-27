// 轮 97 事实取证落盘：候选单事实面（择优依据，供对账/复核）
import { writeFileSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const facts = { round: 97, generatedAt: new Date().toISOString() };

// R84-C1
const ek = readFileSync('src/types/error-kind.ts', 'utf8');
const kinds = [...ek.matchAll(/^\s{2}([A-Z_]+):\s*'([a-z_]+)'/gm)].map((m) => m[2]);
facts['R84-C1'] = { enumValueCount: kinds.length, values: kinds, blocked: 'ADR-023 LOCKED 枚举，需人决策' };

// R88-C1'
const wg = readFileSync('src/services/agent/write-guard.ts', 'utf8');
const sig = wg.match(/export function writeScopeFor\(([\s\S]{0,300}?)\)\s*:\s*WriteGateVerdict/);
facts['R88-C1prime'] = {
  writeScopeForParams: sig ? sig[1].replace(/\s+/g, ' ').trim() : null,
  stillUsesDeletedFieldNames: sig ? (sig[1].includes('relPath') || sig[1].includes('allowedPrefixes')) : null,
};

// R83-C5
const st = execFileSync('git', ['-C', '..', 'status', '--porcelain', '-z'], { encoding: 'utf8' });
const entries = st.split('\0').filter(Boolean).map((e) => ({ xy: e.slice(0, 2), path: e.slice(3) }));
const tracked = entries.filter((e) => !e.xy.startsWith('??'));
const untracked = entries.filter((e) => e.xy.startsWith('??'));
facts['R83-C5'] = {
  trackedDirty: tracked.map((e) => e.path),
  trackedDirtyCount: tracked.length,
  untrackedCount: untracked.length,
  note: '已跟踪脏文件 17 个（.self-upgrade/backlog.json · RSI-REVIEW-LOG-NEW.md · docs/review/round8[1-9x]-rsi-round.md），需权限侧决定提交或丢弃',
};

writeFileSync('../docs/review/round97-facts.json', JSON.stringify(facts, null, 2));
console.log(JSON.stringify(facts, null, 2).slice(0, 2000));
