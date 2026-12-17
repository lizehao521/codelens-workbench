// ESLint 配置 - 包含裸色值检测规则
// 运行：npx eslint src --ext .ts,.tsx

import js from '@eslint/js';
import typescriptEslint from 'typescript-eslint';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';

export default typescriptEslint.config(
  js.configs.recommended,
  ...typescriptEslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    plugins: {
      react,
      'react-hooks': reactHooks,
    },
    languageOptions: {
      parserOptions: {
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
      globals: {
        browser: true,
        es2024: true,
        node: true,
      },
    },
    settings: {
      react: { version: '19.3' },
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react/react-in-jsx-scope': 'off',
      'react/prop-types': 'off',
      
      // ============================================================
      // 裸色值禁用规则 - 核心铁律
      // ============================================================
      'no-restricted-syntax': [
        'error',
        {
          // 禁止内联 style 写裸色值：style={{ color: '#080808' }}
          selector: "JSXAttribute[name.name='style'][value.type='JSXExpressionContainer'] > JSXExpressionContainer > ObjectExpression > Property[key.name=/^(color|background|backgroundColor|border|borderColor|outline|outlineColor|boxShadow|fill|stroke)$/i] > Literal",
          message: '禁止在内联 style 中使用裸色值，请使用 Design Token 类名（如 text-text-primary、bg-bg-primary）',
        },
        {
          // 禁止模板字符串中的十六进制颜色：`color: #080808`
          selector: "TemplateElement[value.raw=/#[0-9a-fA-F]{3,8}/]",
          message: '禁止在模板字符串中使用裸十六进制颜色值，请使用 Design Token',
        },
        {
          // 禁止 rgb/rgba/hsl/hsla 函数调用
          selector: "CallExpression[callee.name=/^(rgb|rgba|hsl|hsla)$/i]",
          message: '禁止使用 rgb/rgba/hsl/hsla 函数，请使用 Design Token 类名',
        },
        {
          // 禁止 tailwind 任意值颜色：bg-[#080808]
          selector: "JSXAttribute[name.name='className'][value.type='JSXExpressionContainer'] > JSXExpressionContainer > TemplateLiteral > TemplateElement[value.raw=/\\b(bg|text|border|ring|fill|stroke|shadow|outline|divide|accent|decoration|placeholder|accent|ring|outline)-?\\[?#[0-9a-fA-F]{3,8}/i]",
          message: '禁止使用 Tailwind 任意值颜色（如 bg-[#080808]），请使用 Design Token 类名（如 bg-bg-primary）',
        },
        {
          // 禁止硬编码十六进制颜色字符串
          selector: "Literal[value=/^#[0-9a-fA-F]{3,8}$/i]",
          message: '禁止硬编码十六进制颜色值，请使用 Design Token 类名',
        },
      ],
      
      // ============================================================
      // 代码质量规则
      // ============================================================
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'warn',
      'prefer-const': 'error',
      'no-var': 'error',
      
      // ============================================================
      // React 规则
      // ============================================================
      'react/jsx-key': 'error',
      'react/self-closing-comp': 'warn',
      'react/no-unescaped-entities': 'warn',

      // 仓库存量写法与 React 19 hooks 新规则冲突（大量「挂载后 setState 同步数据」的 effect），
      // 全量重构不在本轮范围：显式关闭并记录，其余 hooks 规则（rules-of-hooks 等）仍然生效。
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/refs': 'off',
      'react-hooks/static-components': 'off',
    },
  },
  {
    // 与 scripts/check-ui-static.mjs 的豁免口径对齐：canvas 渲染 / Worker 无 DOM 场景必须用具体色值。
    ignores: [
      'node_modules', 'dist', 'build', '.vite', '*.config.*', 'scripts/*.mjs',
      'src/lib/chart-option.ts', 'src/components/ui/data-display/EChart.tsx',
    ],
  }
);