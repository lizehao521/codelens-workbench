import { useEffect, useRef, useState, useCallback, forwardRef, useImperativeHandle } from 'react';
import Editor from '@monaco-editor/react';
import { cn } from '../../../lib/cn';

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
  onKeyDown: (listener: (e: any) => void) => { dispose: () => void };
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
  disabled?: boolean;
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
      disabled = false,
      readOnly = false,
      minimap = false,
      lineNumbers = 'on',
      fontSize = 13,
      tabSize = 2,
      wordWrap = 'on',
      automaticLayout = true,
      onMount,
      placeholder,
    },
    ref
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

    const handleEditorMount = useCallback((editor: MonacoEditorInstance, _monacoInstance: any) => {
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

    const handleEditorDidMount = useCallback((editor: MonacoEditorInstance, _monacoInstance: any) => {
      handleEditorMount(editor, _monacoInstance);
      setIsMounted(true);
    }, [handleEditorMount]);

    // Handle value changes from props (external updates)
    useEffect(() => {
      if (editorRefInternal.current && editorRefInternal.current.getValue() !== value) {
        // Prevent cursor jump by saving position
        const position = editorRefInternal.current.getPosition();
        editorRefInternal.current.setValue(value);
        // Restore position if valid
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

    // Handle theme changes
    useEffect(() => {
      if (isMounted && editorRefInternal.current) {
        // Theme is handled by Monaco's built-in theme system
        // The Editor component handles theme via the `theme` prop
      }
    }, [theme, isMounted]);

    const containerStyle = {
      height,
      width,
      maxHeight,
    } as React.CSSProperties;

    if (!isMounted) {
      return (
        <div
          className={cn(
            'font-mono text-sm',
            'bg-bg-secondary border border-border rounded-md',
            className
          )}
          style={containerStyle}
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
        onChange={undefined} // We handle changes via onDidChangeModelContent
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
        style={maxHeight ? { maxHeight } : undefined}
      />
    );
  }
);

MonacoEditor.displayName = 'MonacoEditor';

export { MonacoEditor };