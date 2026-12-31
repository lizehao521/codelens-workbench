export interface FailureRecovery { kind: 'resume_text'; label: string; prompt: string; }
export interface FailureTrio { code: string; reason: string; nextStep: string; recovery: FailureRecovery; }
