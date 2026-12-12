// vitest setup file - 全局测试配置
import { expect, afterEach } from 'vitest';
import * as matchers from '@testing-library/jest-dom/matchers';

// 扩展 expect 以支持 jest-dom matchers
expect.extend(matchers);

// 每个测试后自动清理
import { cleanup } from '@testing-library/react';
afterEach(() => {
  cleanup();
});