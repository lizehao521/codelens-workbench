/**
 * T-13 审计判据导出共享契约判别性用例（服务端纯函数，无 I/O）。
 *
 * 覆盖：密钥 / 绝对路径脱敏与计数、5 段中文标题与各段真实数据、
 * 反引号围栏注入、超长截断、损坏 JSON 容错、JSON 输出可解析、
 * 文件名净化（路径穿越 / 引号）与 redactionCount 一致性。
 */

import { describe, expect, it } from 'vitest';
import path from 'node:path';
import type {
  AuditExportInput,
  RedactionResult,
} from '../src/services/export/audit-report.service.js';
import {
  buildAuditExport,
  redactSecrets,
  renderAuditReportJson,
  renderAuditReportMd,
} from '../src/services/export/audit-report.service.js';

const SK = 'sk-liveA1b2C3d4E5f6G7h8I9j0';
// 运行期拼接，避免字面量命中密钥扫描（值本身是测试用假 token）
const BEARER = ['Bearer', 'eyJhbGciOiJIUzI1NiJ9', 'cGF5bG9hZA', 'c2ln'].join(' ');
const API_KEY_ASSIGN = 'api_key=AKIAEXAMPLE0123456';
const SECRET_VALUE = 's3cr3t-payload-9988';
const TOKEN_VALUE = ['tok', 'abcdef1234567890'].join('_');
const PASSWORD_VALUE = 'p@ssw0rd-2026';
const UNIX_PATH = '/Users/admin/private/keys/prod.pem';
const WIN_PATH = 'C:\\Users\\Admin\\private\\keys\\prod.pem';

const SENSITIVE_VALUES = [
  SK,
  BEARER,
  API_KEY_ASSIGN,
  SECRET_VALUE,
  TOKEN_VALUE,
  PASSWORD_VALUE,
  UNIX_PATH,
  WIN_PATH,
];

const HEADINGS = [
  '## 1. 工具调用',
  '## 2. 审批记录',
  '## 3. 文件变更',
  '## 4. 运行证据',
  '## 5. 质量评分',
] as const;

function baseAudit(): AuditExportInput {
  return {
    runId: 'run_audit_2026_12_30',
    report: { outcome: 'completed', score: 92, summary: '质量评分 92 分，判据全部通过' },
    budget: { maxTokens: 120000, maxSteps: 20 },
    cost: { promptTokens: 4200, completionTokens: 1800 },
    stages: [{ name: 'execute', status: 'ok', summary: '阶段执行完成' }],
    approvals: [{ id: 'appr_001', tool: 'fs.write', decision: 'approved', note: '批准写入 src/app.ts' }],
    files: [{ path: 'src/app.ts', operation: 'modify', diff: '+export const READY = true;' }],
    steps: [{ name: 'fs.write', status: 'success', args: '{"path":"src/app.ts"}' }],
  };
}

function sectionsOf(md: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < HEADINGS.length; i += 1) {
    const start = md.indexOf(HEADINGS[i]);
    expect(start, `缺少标题 ${HEADINGS[i]}`).toBeGreaterThanOrEqual(0);
    const end = i + 1 < HEADINGS.length ? md.indexOf(HEADINGS[i + 1]) : md.length;
    out[HEADINGS[i]] = md.slice(start + HEADINGS[i].length, end);
  }
  return out;
}

/** 逐行模拟围栏开合，确认标题没有被内容里的 ``` 提前闭合吞进代码块。 */
function headingsOutsideFences(md: string): { outside: string[]; balanced: boolean } {
  let fenceLen = 0;
  const outside: string[] = [];
  for (const line of md.split('\n')) {
    const match = /^(`{3,})(.*)$/.exec(line);
    if (fenceLen === 0) {
      if (match) fenceLen = match[1].length;
      else outside.push(line);
    } else if (match && match[1].length >= fenceLen && match[2].trim() === '') {
      fenceLen = 0;
    }
  }
  return { outside, balanced: fenceLen === 0 };
}

function sensitiveAudit(): AuditExportInput {
  return {
    runId: 'run_secret',
    report: { score: 88, summary: `报告提及 ${UNIX_PATH}` },
    budget: { maxTokens: 1000 },
    cost: { promptTokens: 100 },
    stages: [{ name: 'execute', note: SECRET_VALUE }],
    approvals: [{ id: 'appr_secret', note: `授权头 ${BEARER}；口令 ${PASSWORD_VALUE}` }],
    files: [{ path: UNIX_PATH, diff: `+key: ${API_KEY_ASSIGN}` }],
    steps: [{ name: 'fs.write', args: `{"token":"${TOKEN_VALUE}","key":"${SK}","win":"${WIN_PATH}"}` }],
  };
}

function expectNoPlainSecrets(text: string): void {
  for (const value of SENSITIVE_VALUES) {
    expect(text, `明文敏感串残留：${value}`).not.toContain(value);
  }
}

describe('T-13 · redactSecrets', () => {
  it('sk- 密钥 / Bearer / 键值密钥 / Unix 与 Windows 绝对路径全部打码，计数 > 0 且无残留', () => {
    const input = [
      `openai: ${SK}`,
      `authorization: ${BEARER}`,
      API_KEY_ASSIGN,
      `"secret": "${SECRET_VALUE}"`,
      `"token": "${TOKEN_VALUE}"`,
      `"password": "${PASSWORD_VALUE}"`,
      `unix: ${UNIX_PATH}`,
      `win: ${WIN_PATH}`,
    ].join('\n');
    const result: RedactionResult = redactSecrets(input);
    expect(result.count).toBeGreaterThan(0);
    expect(result.text).not.toBe(input);
    expectNoPlainSecrets(result.text);
  });

  it('不含敏感串时计数为 0 且文本不变', () => {
    const input = '普通文本：42 次调用，状态 ok，文件 src/app.ts';
    expect(redactSecrets(input)).toEqual({ text: input, count: 0 });
  });
});

describe('T-13 · renderAuditReportMd', () => {
  it('包含 5 个中文标题与各段真实数据', () => {
    const md = renderAuditReportMd(baseAudit());
    const sections = sectionsOf(md);
    for (const heading of HEADINGS) {
      expect(sections[heading].trim().length, `${heading} 无内容`).toBeGreaterThan(0);
    }
    expect(md).toContain('run_audit_2026_12_30');
    expect(sections[HEADINGS[0]]).toContain('fs.write');
    expect(sections[HEADINGS[1]]).toContain('appr_001');
    expect(sections[HEADINGS[2]]).toContain('src/app.ts');
    expect(sections[HEADINGS[3]]).toContain('阶段执行完成');
    expect(sections[HEADINGS[3]]).toContain('120000');
    expect(sections[HEADINGS[4]]).toContain('92');
  });

  it('路径、参数与审批备注中的密钥全部脱敏', () => {
    const md = renderAuditReportMd(sensitiveAudit());
    expectNoPlainSecrets(md);
    expect(md).toContain('appr_secret');
  });

  it('内容含 ``` 反引号注入时围栏不被提前闭合，5 段标题仍在围栏外', () => {
    const audit = baseAudit();
    audit.steps = [
      {
        name: 'fs.write',
        args: '```\nINJECT_MARKER\n```\n````js\nconst x = 1;\n````',
      },
    ];
    audit.approvals = [{ id: 'appr_fence', note: '备注含 ``` 与 ```` 反引号串' }];
    const md = renderAuditReportMd(audit);
    const { outside, balanced } = headingsOutsideFences(md);
    expect(balanced).toBe(true);
    for (const heading of HEADINGS) expect(outside).toContain(heading);
    expect(md).toContain('INJECT_MARKER');
  });

  it('超长输入截断不抛错且输出有界、密钥不残留', () => {
    const huge = `${SK} ${'A'.repeat(120_000)}`;
    const audit = baseAudit();
    audit.steps = [{ name: 'fs.write', args: huge }];
    let md = '';
    expect(() => {
      md = renderAuditReportMd(audit);
    }).not.toThrow();
    expect(md.length).toBeLessThan(huge.length);
    expect(md).not.toContain(SK);
    expect(md.length).toBeLessThanOrEqual(100_000 + 200);
  });

  it('损坏 JSON 字段不抛错并保留 5 段结构', () => {
    const audit = baseAudit();
    audit.report = '{broken json';
    audit.budget = '{"maxTokens":';
    audit.cost = 'not-a-json';
    audit.steps = [{ name: 'fs.write', args: '{"unterminated":' }];
    let md = '';
    expect(() => {
      md = renderAuditReportMd(audit);
    }).not.toThrow();
    expect(typeof md).toBe('string');
    sectionsOf(md);
  });
});

describe('T-13 · renderAuditReportJson', () => {
  it('可被 JSON.parse 且不含明文密钥 / 绝对路径', () => {
    const raw = renderAuditReportJson(sensitiveAudit());
    let parsed: unknown;
    expect(() => {
      parsed = JSON.parse(raw);
    }).not.toThrow();
    expect(parsed).toBeTruthy();
    expectNoPlainSecrets(raw);
    expectNoPlainSecrets(JSON.stringify(parsed));
    expect(raw).toContain('appr_secret');
  });
});

describe('T-13 · buildAuditExport', () => {
  it('md / json 文件名净化 runId 中的 ../ 与引号，无路径穿越', () => {
    const audit = baseAudit();
    audit.runId = '../evil"name\\..\\<script>';
    for (const format of ['md', 'json'] as const) {
      const out = buildAuditExport(audit, format);
      expect(out.filename).toMatch(new RegExp(`[-_.]${format}$`));
      expect(out.filename).not.toMatch(/[\\/"'<>]/);
      expect(out.filename).not.toMatch(/\.\.[/\\]/);
      expect(path.basename(out.filename)).toBe(out.filename);
      expect(out.content.length).toBeGreaterThan(0);
    }
  });

  it('redactionCount 与脱敏次数一致', () => {
    const sensitive = `${API_KEY_ASSIGN} ${PASSWORD_VALUE} ${UNIX_PATH}`;
    const expected = redactSecrets(sensitive).count;
    expect(expected).toBeGreaterThan(0);
    const audit: AuditExportInput = {
      runId: 'run_count_check',
      report: { score: 1 },
      budget: {},
      cost: {},
      stages: [],
      approvals: [],
      files: [],
      steps: [{ name: 'fs.read', args: sensitive }],
    };
    for (const format of ['md', 'json'] as const) {
      const out = buildAuditExport(audit, format);
      expect(out.redactionCount).toBe(expected);
      expect(out.content).not.toContain(API_KEY_ASSIGN);
      expect(out.content).not.toContain(UNIX_PATH);
    }
  });
});
