// Markdown 渲染 —— react-markdown + remark-gfm + rehype-highlight（默认禁原始 HTML，XSS 防线）
// 围栏代码块走 CodeBlock（带语言标签 + 复制）；行内 code 渲染为等宽 chip

import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import { CodeBlock } from './CodeBlock';

interface MarkdownContentProps {
  content: string;
}

/** 判断 URL 是否安全（禁止 javascript:, data:, vbscript: 等危险协议） */
function isSafeUrl(url: string): boolean {
  try {
    const urlObj = new URL(url, 'http://localhost');
    const protocol = urlObj.protocol.toLowerCase();
    return protocol === 'http:' || protocol === 'https:' || protocol === 'mailto:';
  } catch {
    // 相对路径或无效 URL，允许通过（由浏览器处理）
    return true;
  }
}

export function MarkdownContent({ content }: MarkdownContentProps) {
  return (
    <div className="markdown-body text-md leading-relaxed text-text-primary">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={{
          // code 组件自行渲染 pre，避免 pre>pre 嵌套
          pre: ({ children }) => <>{children}</>,
          code: ({ className, children }) => {
            const classNameStr: string = className ?? '';
            const match = /language-([\w-]+)/.exec(classNameStr);
            if (match) {
              return (
                <CodeBlock className={classNameStr} lang={match[1]}>
                  {children}
                </CodeBlock>
              );
            }
            return (
              <code className="rounded-sm bg-bg-tertiary px-1 py-0.5 font-mono text-code text-text-primary">
                {children}
              </code>
            );
          },
          a: ({ children, href }) => {
            const safeHref = href && isSafeUrl(href) ? href : '#';
            return (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="text-accent hover:underline"
              >
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
