// Token 文档生成脚本
// 从 design-tokens.css 解析 CSS 变量，生成 Markdown 文档

import { readFileSync, writeFileSync, existsSync } from 'fs';
import { resolve } from 'path';

const TOKENS_CSS_PATH = resolve(__dirname, '../client/src/styles/design-tokens.css');
const OUTPUT_PATH = resolve(__dirname, '../docs/design-tokens.md');

interface Token {
  name: string;
  value: string;
  category: string;
  description?: string;
  darkValue?: string;
  lightValue?: string;
}

function parseTokens(cssContent: string): Token[] {
  const tokens: Token[] = [];
  const lines = cssContent.split('\n');
  
  let currentCategory = '未分类';
  let inDarkSection = false;
  let inLightSection = false;
  let inRootSection = false;

  for (const line of lines) {
    const trimmed = line.trim();
    
    // 检测分类注释
    if (trimmed.startsWith('/*') && trimmed.includes('──')) {
      const match = trimmed.match(/──\s*(.+?)\s*──/);
      if (match) {
        currentCategory = match[1].trim();
      }
      continue;
    }

    // 检测主题区块
    if (trimmed.includes('[data-theme="dark"]') || trimmed.includes(':root[data-theme="dark"]')) {
      inDarkSection = true;
      inLightSection = false;
      inRootSection = false;
      continue;
    }
    if (trimmed.includes('[data-theme="light"]')) {
      inLightSection = true;
      inDarkSection = false;
      inRootSection = false;
      continue;
    }
    if (trimmed.startsWith(':root') && !trimmed.includes('[data-theme')) {
      inRootSection = true;
      inDarkSection = false;
      inLightSection = false;
      continue;
    }

    // 解析 CSS 变量
    const varMatch = trimmed.match(/^--([\w-]+):\s*(.+?);/);
    if (varMatch) {
      const name = varMatch[1];
      const value = varMatch[2].trim();
      
      // 跳过非值行（如 @import、@theme 等）
      if (value.startsWith('@') || value.includes('{') || value.includes('}')) continue;

      const existingToken = tokens.find(t => t.name === name);
      const tokenData: Partial<Token> = {
        name: `--${name}`,
        category: currentCategory,
        value,
      };

      if (inDarkSection) {
        tokenData.darkValue = value;
      } else if (inLightSection) {
        tokenData.lightValue = value;
      } else if (inRootSection) {
        tokenData.value = value;
      } else {
        tokenData.value = value;
      }

      if (existingToken) {
        Object.assign(existingToken, tokenData);
      } else {
        tokens.push(tokenData as Token);
      }
    }
  }

  return tokens;
}

function categorizeToken(name: string): string {
  if (name.startsWith('--c-')) {
    if (name.includes('bg-')) return '背景色';
    if (name.includes('text-')) return '文本色';
    if (name.includes('border')) return '边框色';
    if (name.includes('accent')) return '强调色';
    if (name.includes('success') || name.includes('warning') || name.includes('danger')) return '语义色';
    if (name.includes('diff-')) return 'Diff 色';
    if (name.includes('syntax-')) return '语法高亮色';
    if (name.includes('shadow')) return '阴影';
    if (name.includes('glow') || name.includes('glass') || name.includes('edge') || name.includes('shimmer') || name.includes('ambient')) return 'Linear 效果层';
    if (name.includes('font-')) return '字体';
    if (name.includes('motion') || name.includes('ease') || name.includes('caret')) return '动效';
    if (name.includes('focus')) return '焦点环';
    if (name.includes('z-')) return 'Z-Index';
    return '颜色原语';
  }
  if (name.startsWith('--space-') || name.startsWith('--container-') || name.startsWith('--bp-')) {
    return '间距与布局';
  }
  return '其他';
}

function generateMarkdown(tokens: Token[]): string {
  const categorized = tokens.reduce((acc, token) => {
    const cat = categorizeToken(token.name);
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(token);
    return acc;
  }, {} as Record<string, Token[]>);

  let md = `# Design Tokens 文档\n\n`;
  md += `> 自动生成于 ${new Date().toISOString()}\n`;
  md += `> 来源：\`client/src/styles/design-tokens.css\`\n\n`;
  md += `---\n\n`;

  const categoryOrder = [
    '背景色', '文本色', '边框色', '强调色', '语义色', 'Diff 色', '语法高亮色',
    '阴影', 'Linear 效果层', '字体', '动效', '焦点环', 'Z-Index',
    '间距与布局', '颜色原语', '其他'
  ];

  for (const category of categoryOrder) {
    const catTokens = categorized[category];
    if (!catTokens || catTokens.length === 0) continue;

    md += `## ${category}\n\n`;
    md += `| Token | 深色模式 | 浅色模式 | 通用值 | 说明 |\n`;
    md += `|-------|----------|----------|--------|------|\n`;

    for (const token of catTokens) {
      const dark = token.darkValue || token.value || '—';
      const light = token.lightValue || '—';
      const common = (!token.darkValue && !token.lightValue && token.value) ? token.value : '—';
      const desc = token.description || '';
      md += `| \`${token.name}\` | \`${dark}\` | \`${light}\` | \`${common}\` | ${desc} |\n`;
    }
    md += '\n';
  }

  // Tailwind v4 映射表
  md += `## Tailwind v4 映射\n\n`;
  md += `以下 Token 已映射到 Tailwind v4 \`@theme\` 指令：\n\n`;
  md += `| CSS 变量 | Tailwind 工具类 | 说明 |\n`;
  md += `|----------|----------------|------|\n`;
  
  const tailwindMappings: Array<[string, string, string]> = [
    ['--c-bg-primary', 'bg-bg-primary', '页面主背景'],
    ['--c-bg-secondary', 'bg-bg-secondary', '卡片/面板背景'],
    ['--c-bg-tertiary', 'bg-bg-tertiary', '悬浮/输入框背景'],
    ['--c-bg-inset', 'bg-bg-inset', '内嵌/凹陷背景'],
    ['--c-text-primary', 'text-text-primary', '主文本'],
    ['--c-text-secondary', 'text-text-secondary', '次文本'],
    ['--c-text-tertiary', 'text-text-tertiary', '辅助文本'],
    ['--c-text-on-accent', 'text-text-on-accent', '强调色上文本'],
    ['--c-border', 'border-border', '标准边框'],
    ['--c-border-subtle', 'border-border-subtle', '微弱边框'],
    ['--c-accent', 'bg-accent / text-accent', '主强调色'],
    ['--c-accent-hover', 'bg-accent-hover', '强调色悬停'],
    ['--c-accent-active', 'bg-accent-active', '强调色激活'],
    ['--c-accent-subtle', 'bg-accent-subtle', '强调色微弱'],
    ['--c-success', 'text-success / bg-success', '成功色'],
    ['--c-warning', 'text-warning / bg-warning', '警告色'],
    ['--c-danger', 'text-danger / bg-danger', '危险色'],
    ['--c-success-subtle', 'bg-success-subtle', '成功色微弱'],
    ['--c-warning-subtle', 'bg-warning-subtle', '警告色微弱'],
    ['--c-danger-subtle', 'bg-danger-subtle', '危险色微弱'],
    ['--c-shadow-overlay', 'shadow-overlay', '浮层阴影'],
    ['--c-shadow-drag', 'shadow-drag', '拖拽阴影'],
    ['--c-font-ui', 'font-sans', 'UI 字体'],
    ['--c-font-mono', 'font-mono', '等宽字体'],
    ['--text-xs', 'text-xs', '12px'],
    ['--text-sm', 'text-sm', '13px'],
    ['--text-base', 'text-base', '14px'],
    ['--text-md', 'text-md', '16px'],
    ['--text-lg', 'text-lg', '20px'],
    ['--text-xl', 'text-xl', '24px'],
    ['--text-2xl', 'text-2xl', '32px'],
    ['--text-code', 'text-code', '14px 等宽'],
    ['--radius-sm', 'rounded-sm', '4px'],
    ['--radius-md', 'rounded-md', '8px'],
    ['--radius-lg', 'rounded-lg', '12px'],
    ['--c-motion-fast', 'duration-150', '150ms'],
    ['--c-motion-base', 'duration-250', '250ms'],
    ['--c-ease-standard', 'ease-standard', '标准缓动'],
    ['--c-focus-ring', 'focus-ring', '焦点环'],
    ['--c-z-sticky', 'z-sticky', '100'],
    ['--c-z-dropdown', 'z-dropdown', '200'],
    ['--c-z-drawer', 'z-drawer', '300'],
    ['--c-z-modal', 'z-modal', '400'],
    ['--c-z-toast', 'z-toast', '500'],
    ['--space-1', 'space-1', '4px'],
    ['--space-2', 'space-2', '8px'],
    ['--space-3', 'space-3', '12px'],
    ['--space-4', 'space-4', '16px'],
    ['--space-5', 'space-5', '20px'],
    ['--space-6', 'space-6', '24px'],
    ['--space-8', 'space-8', '32px'],
    ['--space-10', 'space-10', '40px'],
    ['--space-12', 'space-12', '48px'],
    ['--space-16', 'space-16', '64px'],
    ['--container-narrow', 'max-w-narrow', '480px'],
    ['--container-wide', 'max-w-wide', '960px'],
    ['--bp-sm', 'sm', '640px'],
    ['--bp-md', 'md', '768px'],
    ['--bp-lg', 'lg', '1024px'],
    ['--bp-xl', 'xl', '1280px'],
  ];

  for (const [cssVar, twClass, desc] of tailwindMappings) {
    md += `| \`${cssVar}\` | \`${twClass}\` | ${desc} |\n`;
  }

  md += `\n---\n\n`;
  md += `## 使用规范\n\n`;
  md += `1. **禁止裸色值**：组件层只能使用 Design Token 类名（如 \`bg-bg-primary\`、\`text-text-primary\`），\n   严禁使用 \`#080808\`、\`rgba(...)\` 等硬编码色值。\n`;
  md += `2. **语义化命名**：根据用途选择 Token，而非根据视觉效果。例如用 \`text-text-secondary\` 而非 \`text-gray-400\`。\n`;
  md += `3. **双主题适配**：所有颜色 Token 必须在深色/浅色模式下均可用，浅色值在 \`[data-theme="light"]\` 下定义。\n`;
  md += `4. **间距系统**：使用 \`space-*\` 系列（4px 基准网格），不使用任意像素值。\n`;
  md += `5. **圆角上限**：最大 \`rounded-lg\` (12px)，禁止更大圆角。\n`;
  md += `6. **动效标准**：仅使用 \`duration-150\` (fast) 和 \`duration-250\` (base)，缓动用 \`ease-standard\`。\n`;
  md += `7. **阴影层级**：仅 \`shadow-overlay\` (浮层) 和 \`shadow-drag\` (拖拽)，禁止其他阴影。\n`;
  md += `8. **Z-Index 语义化**：使用 \`z-sticky\` 到 \`z-toast\`，禁止任意数值。\n`;

  return md;
}

function main() {
  try {
    if (!existsSync(TOKENS_CSS_PATH)) {
      console.error(`❌ 找不到 Token 文件：${TOKENS_CSS_PATH}`);
      process.exit(1);
    }

    const cssContent = readFileSync(TOKENS_CSS_PATH, 'utf-8');
    const tokens = parseTokens(cssContent);
    const markdown = generateMarkdown(tokens);
    
    writeFileSync(OUTPUT_PATH, markdown, 'utf-8');
    
    console.log(`✅ Token 文档已生成：${OUTPUT_PATH}`);
    console.log(`📊 共解析 ${tokens.length} 个 Token`);
    
    // 统计分类
    const categories = tokens.reduce((acc, t) => {
      const cat = categorizeToken(t.name);
      acc[cat] = (acc[cat] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);
    
    console.log('\n📋 分类统计：');
    for (const [cat, count] of Object.entries(categories)) {
      console.log(`  ${cat}: ${count}`);
    }
  } catch (error) {
    console.error('❌ 生成失败：', error);
    process.exit(1);
  }
}

main();