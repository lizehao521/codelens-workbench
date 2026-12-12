// BUG-4 回归：删除会话时清理该会话的令牌映射，避免 localStorage 中令牌只增不减。
// mock localStorage，使每个用例互不污染（jsdom 的全局 localStorage 在用例间会残留）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deleteDeviceTokenForSession,
  loadAllDeviceTokens,
  loadDeviceToken,
  saveDeviceToken,
} from '../src/lib/device-store';

function mockStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, String(value));
    },
  };
}

beforeEach(() => {
  vi.stubGlobal('localStorage', mockStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('deleteDeviceTokenForSession（BUG-4）', () => {
  it('删除 s1 后 loadAllDeviceTokens 不含 s1 令牌，s2 不受影响', () => {
    saveDeviceToken('token-s1', 's1');
    saveDeviceToken('token-s2', 's2');
    expect(loadAllDeviceTokens().sort()).toEqual(['token-s1', 'token-s2']);

    deleteDeviceTokenForSession('s1');

    expect(loadAllDeviceTokens()).toEqual(['token-s2']);
    expect(loadDeviceToken('s1')).toBeNull();
    expect(loadDeviceToken('s2')).toBe('token-s2');
  });

  it('删除不存在的会话是空操作，不破坏其它映射', () => {
    saveDeviceToken('token-s2', 's2');
    deleteDeviceTokenForSession('not-exist');
    expect(loadAllDeviceTokens()).toEqual(['token-s2']);
  });

  it('_legacy 兜底令牌在删除某会话后仍保留（方案 B 多会话共享）', () => {
    saveDeviceToken('shared-token', null);
    saveDeviceToken('shared-token', 's1');
    deleteDeviceTokenForSession('s1');
    // 每会话键已删除，但 _legacy 仍保留，loadList 仍能用共享令牌查到其它会话
    expect(loadDeviceToken()).toBe('shared-token');
  });
});
