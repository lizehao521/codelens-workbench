// 轮 73 · 需求 md → Intake：字段抽取 + 缺失项识别（确定性，无网络）。
// 输入格式约定：`# 标题` + `- 键：值` 列表；「缺失项」的值按顿号/逗号拆成子字段。

import type { BriefField, Intake } from './studio.types.js';

/** 固定字段表：key → 中文标签。顺序即产物 JSON 里的顺序（确定性）。 */
const FIELD_DEFS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'client', label: '客户' },
  { key: 'eventType', label: '活动类型' },
  { key: 'goal', label: '目标' },
  { key: 'budget', label: '预算档' },
  { key: 'date', label: '时间' },
  { key: 'venue', label: '场地' },
  { key: 'taboo', label: '禁忌' },
  { key: 'missingItems', label: '缺失项' },
];

/** 「缺失项」里每个条目也各自成为可缺失的派生字段（进 missingKeys）。 */
const MISSING_ITEM_KEYS: ReadonlyArray<{ match: string; key: string; label: string }> = [
  { match: '品牌视觉资产', key: 'brandAssets', label: '品牌视觉资产' },
  { match: '往届案例', key: 'pastCases', label: '往届案例' },
];

function parseTitle(md: string): string {
  for (const raw of md.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('# ')) return line.slice(2).trim();
  }
  return '未命名需求';
}

/** 抽 `- 键：值`（兼容全角冒号与半角冒号）。 */
function parseEntries(md: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const raw of md.split('\n')) {
    const line = raw.trim();
    if (!line.startsWith('- ')) continue;
    const body = line.slice(2);
    const idxFull = body.indexOf('：');
    const idxHalf = body.indexOf(':');
    let idx = -1;
    if (idxFull >= 0 && idxHalf >= 0) idx = Math.min(idxFull, idxHalf);
    else idx = Math.max(idxFull, idxHalf);
    if (idx <= 0) continue;
    const key = body.slice(0, idx).trim();
    const value = body.slice(idx + 1).trim();
    if (key.length > 0 && value.length > 0) map.set(key, value);
  }
  return map;
}

export function parseIntake(md: string): Intake {
  const title = parseTitle(md);
  const entries = parseEntries(md);
  const fields: BriefField[] = [];
  const missingKeys: string[] = [];

  for (const def of FIELD_DEFS) {
    const value = entries.get(def.label) ?? null;
    const missing = value === null;
    fields.push({ key: def.key, label: def.label, value, missing });
    if (missing) missingKeys.push(def.key);
  }

  // 「缺失项」声明的每一项：登记为派生字段（value=null, missing=true）。
  const declaredMissing = entries.get('缺失项') ?? '';
  const items = declaredMissing.split(/[、,，]/).map((s) => s.trim()).filter((s) => s.length > 0);
  for (const item of items) {
    const known = MISSING_ITEM_KEYS.find((k) => item.includes(k.match));
    const key = known ? known.key : `missing:${item}`;
    const label = known ? known.label : item;
    fields.push({ key, label, value: null, missing: true });
    missingKeys.push(key);
  }

  return { title, fields, missingKeys };
}

/** 取字段值；缺失时返回占位符（供文案模板拼接用）。 */
export function fieldValue(intake: Intake, key: string, placeholder: string): string {
  const f = intake.fields.find((x) => x.key === key);
  if (!f || f.value === null) return placeholder;
  return f.value;
}