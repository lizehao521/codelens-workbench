/**
 * 对抗复制体凭据解析判据（attribution=human，用户 2026-12-06 指示）。
 * CODE_REVIEW_CHALLENGER_BASE_URL / _API_KEY / _MODEL 三项按字段回退主凭据；
 * 全空 = 未配置异构复制体，原样返回主凭据（向后兼容，行为与旧版一致）。
 */
import { describe, expect, it } from 'vitest';
import { resolveChallengerCreds } from '../../src/services/code-review/challenger-creds.js';

const primary = { baseUrl: 'https://primary', apiKey: 'pk', model: 'pm' };

describe('resolveChallengerCreds', () => {
  it('全空 → 原样返回主凭据', () => {
    expect(resolveChallengerCreds({}, primary)).toEqual(primary);
  });
  it('只配 model → 其余字段回退主凭据', () => {
    expect(resolveChallengerCreds({ CODE_REVIEW_CHALLENGER_MODEL: 'cm' }, primary)).toEqual({
      baseUrl: 'https://primary', apiKey: 'pk', model: 'cm',
    });
  });
  it('三项全配 → 完全独立于主凭据', () => {
    expect(resolveChallengerCreds({
      CODE_REVIEW_CHALLENGER_BASE_URL: 'https://challenger',
      CODE_REVIEW_CHALLENGER_API_KEY: 'ck',
      CODE_REVIEW_CHALLENGER_MODEL: 'cm',
    }, primary)).toEqual({ baseUrl: 'https://challenger', apiKey: 'ck', model: 'cm' });
  });
  it('空白串视同未配置（trim 后为空不生效）', () => {
    expect(resolveChallengerCreds({ CODE_REVIEW_CHALLENGER_MODEL: '   ' }, primary)).toEqual(primary);
  });
});
