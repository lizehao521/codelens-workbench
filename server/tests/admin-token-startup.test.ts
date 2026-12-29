// 启动期管理员令牌告警与 env schema 判据（方案 B）。
// 覆盖：非回环无令牌告警、回环精确判定（含 IPv4-mapped / 尾点 / 假回环域名）、有令牌不告警、
// readAdminToken trim、envSchema 默认值、app.ts 接线。

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { adminExposureWarning, readAdminToken } from '../src/config/admin-token.js';
import { envSchema } from '../src/config/env.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const appSource = readFileSync(path.resolve(here, '..', 'src', 'app.ts'), 'utf8');
/** 去掉块/行注释，避免「注释里提了一句」也把接线断言判绿。 */
const appCode = appSource.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

describe('adminExposureWarning', () => {
  it('0.0.0.0 且无令牌 → 返回告警，含 HOST / ADMIN_TOKEN 字样与当前 host', () => {
    const warning = adminExposureWarning('0.0.0.0', '');
    expect(warning).not.toBeNull();
    expect(warning).toContain('HOST');
    expect(warning).toContain('ADMIN_TOKEN');
    expect(warning).toContain('0.0.0.0');
  });

  it('回环地址（127.x / ::1 / IPv4-mapped / localhost / 尾点）无令牌 → null', () => {
    for (const host of [
      '127.0.0.1',
      '127.0.0.2',
      '::1',
      '[::1]',
      '0:0:0:0:0:0:0:1',
      '::ffff:127.0.0.1',
      'LOCALHOST',
      'localhost.',
      ' ::1 ',
    ]) {
      expect(adminExposureWarning(host, ''), host).toBeNull();
    }
  });

  it('非回环地址（0.0.0.0 / :: / 假回环域名 / 空串）无令牌 → 告警（fail-closed）', () => {
    for (const host of ['0.0.0.0', '::', '', '127.evil.example', '192.168.1.10', 'example.com']) {
      expect(adminExposureWarning(host, ''), host).not.toBeNull();
    }
  });

  it('非回环但有令牌（trim 后非空）→ null；空白令牌视为未配置', () => {
    expect(adminExposureWarning('0.0.0.0', 'secret-token')).toBeNull();
    expect(adminExposureWarning('0.0.0.0', '  secret-token  ')).toBeNull();
    const warning = adminExposureWarning('0.0.0.0', '   ');
    expect(warning).not.toBeNull();
    expect(warning).toContain('HOST=0.0.0.0');
  });
});

describe('配置与接线', () => {
  it('readAdminToken 保留 trim 行为；默认来源为 config（envSchema 同一来源）', () => {
    expect(readAdminToken({ ADMIN_TOKEN: '  tok  ' } as NodeJS.ProcessEnv)).toBe('tok');
    expect(readAdminToken({} as NodeJS.ProcessEnv)).toBe('');
    expect(envSchema.parse({ ADMIN_TOKEN: '  spaced  ' }).ADMIN_TOKEN.trim()).toBe('spaced');
  });

  it('envSchema 默认 ADMIN_TOKEN 为空串', () => {
    expect(envSchema.parse({}).ADMIN_TOKEN).toBe('');
  });

  it('app.ts 启动块接线 adminExposureWarning（剥离注释后的静态断言）', () => {
    expect(appCode).toMatch(/adminExposureWarning\(\s*config\.host\s*,\s*config\.adminToken\s*\)/);
    expect(appCode).toMatch(/if\s*\(\s*warning\s*\)\s*console\.warn\(\s*warning\s*\)/);
    // 告警必须在 listen 之前发出
    expect(appCode.indexOf('adminExposureWarning(')).toBeLessThan(appCode.indexOf('app.listen('));
  });
});
