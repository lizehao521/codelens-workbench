import type { Overview, Round, RoundDetail, Duel, ProbeCase, Decision, Stage, AgentRun, PipelineEvent, CandidateModule, OpsHealth, ParsedVerdict } from './types';

const BASE = '';
const FETCH_TIMEOUT_MS = 15_000;

async function get<T>(path: string): Promise<T> {
  // FIX: [W-6] fetch 加超时，防止服务端挂起时前端永久等待
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}${path}`, { signal: controller.signal });
    if (!res.ok) throw new Error(`API ${path} -> ${res.status}`);
    return await res.json() as Promise<T>;
  } finally {
    clearTimeout(timer);
  }
}
async function post<T>(path: string, body?: unknown): Promise<T> {
  // FIX: [W-6] fetch 加超时
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}),
      signal: controller.signal,
    });
    const data = await res.json() as T & { error?: string };
    if (!res.ok) throw new Error(data.error ?? `API ${path} -> ${res.status}`);
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  overview: () => get<Overview>('/api/overview'),
  rounds: () => get<Round[]>('/api/rounds'),
  round: (id: string) => get<RoundDetail>(`/api/rounds/${encodeURIComponent(id)}`),
  duels: () => get<Duel[]>('/api/duels'),
  probeCases: () => get<ProbeCase[]>('/api/probe-cases'),
  stages: () => get<Stage[]>('/api/stages'),
  decisions: () => get<Decision[]>('/api/decisions'),
  // L2 可操作 API
  opsHealth: () => get<OpsHealth>('/api/ops/health'),
  agentRuns: () => get<AgentRun[]>('/api/ops/agent-runs'),
  pipelineEvents: (round?: string) => get<PipelineEvent[]>(`/api/ops/pipeline-events${round ? `?round=${encodeURIComponent(round)}` : ''}`),
  candidates: () => get<CandidateModule[]>('/api/ops/candidates'),
  parseVerdict: (file: string) => post<ParsedVerdict>('/api/ops/parse-verdict', { file }),
  importVerdict: (file: string) => post<{ ok: boolean; roundId: string; imported: number }>('/api/ops/import-verdict', { file }),
  buildTaskBook: (opts: { round: string; topic: string; targetModule: string; sourceCode: string; role: 'A' | 'B' }) =>
    post<{ ok: boolean; taskBook: string; chars: number }>('/api/ops/build-taskbook', opts),
  dispatchPreview: (opts: { port: number; side: 'A' | 'B'; taskFile: string }) =>
    post<{ ok: boolean; command: string; note: string }>('/api/ops/dispatch-preview', opts),
  setCandidateStatus: (id: string, status: string) => post<{ ok: boolean }>(`/api/ops/candidates/${encodeURIComponent(id)}/status`, { status }),
};
