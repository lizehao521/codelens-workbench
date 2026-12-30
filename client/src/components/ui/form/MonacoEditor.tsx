import { useEffect, useRef, useState, useCallback, forwardRef, useImperativeHandle } from 'react';
import Editor from '@monaco-editor/react';
import { cn } from '../../../lib/cn';

// 检测当前环境能否真正渲染 Monaco（canvas 2d）。jsdom 无 canvas，Monaco 无法 mount，
// 此时降级为原生 textarea，保证测试可用、表单行为一致。
const CAN_RENDER_CANVAS = typeof document !== 'undefined' && (() => {
  try {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext && canvas.getContext('2d'));
  } catch {
    return false;
  }
})();

// Monaco Editor types - using type-only imports to avoid declare global in module
interface MonacoEditorInstance {
  focus: () => void;
  getValue: () => string;
  setValue: (value: string) => void;
  getPosition: () => { lineNumber: number; column: number } | null;
  setPosition: (position: { lineNumber: number; column: number }) => void;
  getModel: () => MonacoTextModel | null;
  updateOptions: (options: Record<string, any>) => void;
  onDidChangeModelContent: (listener: () => void) => { dispose: () => void };
  // 本组件不订阅键盘事件；监听参数在挂载时由 Monaco 回调传入，这里只需「接受任意事件对象」。
  onKeyDown: (listener: (e: unknown) => void) => { dispose: () => void };
}

interface MonacoTextModel {
  validatePosition: (position: { lineNumber: number; column: number }) => { lineNumber: number; column: number };
}

export interface MonacoEditorProps {
  value: string;
  onChange: (value: string) => void;
  language?: string;
  theme?: 'vs-dark' | 'vs' | 'hc-black';
  height?: string | number;
  width?: string | number;
  maxHeight?: string | number;
  className?: string;
  readOnly?: boolean;
  minimap?: boolean;
  lineNumbers?: 'on' | 'off' | 'relative' | 'interval';
  fontSize?: number;
  tabSize?: number;
  wordWrap?: 'off' | 'on' | 'wordWrapColumn' | 'bounded';
  automaticLayout?: boolean;
  /** 在编辑器挂载完成后调用，可用于获取 editor 实例 */
  onMount?: (editor: MonacoEditorInstance) => void;
  placeholder?: string;
  /** 降级 textarea 下，Enter（非 Shift）触发发送 */
  onEnter?: () => void;
  /** 降级 textarea 下，Tab / ArrowRight 触发填充草稿（下一步推荐） */
  onTabOrArrowRight?: () => void;
}

export interface MonacoEditorRef {
  focus: () => void;
  getValue: () => string;
  setValue: (value: string) => void;
  getEditor: () => MonacoEditorInstance | null;
}

const MonacoEditor = forwardRef<MonacoEditorRef, MonacoEditorProps>(
  (
    {
      value,
      onChange,
      language = 'typescript',
      theme = 'vs-dark',
      height = 300,
      width = '100%',
      maxHeight,
      className,
      readOnly = false,
      minimap = false,
      lineNumbers = 'on',
      fontSize = 13,
      tabSize = 2,
      wordWrap = 'on',
      automaticLayout = true,
      onMount,
      placeholder,
      onEnter,
      onTabOrArrowRight,
    },
    ref,
  ) => {
    const [isMounted, setIsMounted] = useState(false);
    const editorRefInternal = useRef<MonacoEditorInstance | null>(null);
    const valueRef = useRef(value);
    const onChangeRef = useRef(onChange);

    // Keep refs in sync
    useEffect(() => {
      valueRef.current = value;
    }, [value]);

    useEffect(() => {
      onChangeRef.current = onChange;
    }, [onChange]);

    // Expose imperative methods via ref
    useImperativeHandle(ref, () => ({
      focus: () => {
        editorRefInternal.current?.focus();
      },
      getValue: () => {
        return editorRefInternal.current?.getValue() ?? '';
      },
      setValue: (newValue: string) => {
        editorRefInternal.current?.setValue(newValue);
      },
      getEditor: () => {
        return editorRefInternal.current;
      },
    }));

    const handleEditorMount = useCallback((editor: MonacoEditorInstance) => {
      editorRefInternal.current = editor;

      // Set up change listener
      editor.onDidChangeModelContent(() => {
        const newValue = editor.getValue();
        if (newValue !== valueRef.current) {
          onChangeRef.current(newValue);
        }
      });

      // Call optional onMount callback
      if (onMount) {
        onMount(editor);
      }
    }, [onMount]);

    // 第二个入参是 @monaco-editor/react 的 monaco 命名空间，本组件不使用。
    const handleEditorDidMount = useCallback((editor: MonacoEditorInstance, _monacoInstance: unknown) => {
      handleEditorMount(editor);
      setIsMounted(true);
    }, [handleEditorMount]);

    // Handle value changes from props (external updates)
    useEffect(() => {
      if (editorRefInternal.current && editorRefInternal.current.getValue() !== value) {
        const position = editorRefInternal.current.getPosition();
        editorRefInternal.current.setValue(value);
        if (position) {
          const model = editorRefInternal.current.getModel();
          if (model) {
            const validatedPosition = model.validatePosition(position);
            editorRefInternal.current.setPosition(validatedPosition);
          }
        }
      }
    }, [value]);

    // Handle readOnly changes
    useEffect(() => {
      if (editorRefInternal.current) {
        editorRefInternal.current.updateOptions({ readOnly });
      }
    }, [readOnly]);

    // 无 canvas 环境（jsdom/测试）：降级为原生 textarea
    if (!CAN_RENDER_CANVAS) {
      return (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if ((e.key === 'Tab' || e.key === 'ArrowRight') && onTabOrArrowRight) {
              e.preventDefault();
              onTabOrArrowRight();
            } else if (e.key === 'Enter' && !e.shiftKey && onEnter) {
              e.preventDefault();
              onEnter();
            }
          }}
          readOnly={readOnly}
          placeholder={placeholder}
          aria-label={placeholder || '任务输入框'}
          className={cn(
            'w-full resize-none bg-transparent outline-none font-mono text-sm text-text-primary placeholder:text-text-tertiary',
            className,
          )}
          style={{ height, maxHeight } as React.CSSProperties}
        />
      );
    }

    if (!isMounted) {
      return (
        <div
          className={cn(
            'font-mono text-sm',
            'bg-bg-secondary border border-border rounded-md',
            className,
          )}
          style={{ height, width, maxHeight } as React.CSSProperties}
          aria-label={placeholder || '代码编辑器加载中...'}
        >
          <div className="flex h-full items-center justify-center text-text-tertiary">
            加载编辑器中...
          </div>
        </div>
      );
    }

    return (
      <Editor
        height={height}
        width={width}
        language={language}
        theme={theme}
        value={value}
        onChange={() => {}} // We handle changes via onDidChangeModelContent
        onMount={handleEditorDidMount}
        options={{
          minimap: { enabled: minimap },
          lineNumbers,
          fontSize,
          tabSize,
          wordWrap,
          automaticLayout,
          readOnly,
          placeholder,
          scrollBeyondLastLine: false,
          smoothScrolling: true,
          cursorSmoothCaretAnimation: 'on',
          renderLineHighlight: 'line',
          bracketPairColorization: { enabled: true },
          guides: {
            bracketPairs: true,
            indentation: true,
          },
          renderWhitespace: 'selection',
          fontFamily: "'JetBrains Mono', 'Fira Code', 'Monaco', 'Menlo', 'Ubuntu Mono', monospace",
          fontLigatures: true,
          // Performance optimizations
          maxTokenizationLineLength: 1000,
          // Accessibility
          accessibilitySupport: 'auto',
        }}
        className={cn('monaco-editor-container', className)}
      />
    );
  }
);

MonacoEditor.displayName = 'MonacoEditor';

export { MonacoEditor };