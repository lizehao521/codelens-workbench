// useMediaQuery - 媒体查询 Hook
// 用于响应式设计、主题检测、reduced-motion 等

import { useState, useEffect } from 'react';

/** MediaQueryListEvent 类型声明 */
interface MediaQueryListEvent extends Event {
  matches: boolean;
  media: string;
}

// ============================================================
// 断点常量（对齐 design-tokens.css / Tailwind v4）
// ============================================================

export const BREAKPOINTS = {
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  '2xl': 1536,
} as const;

export type BreakpointKey = keyof typeof BREAKPOINTS;

/** 生成媒体查询字符串 */
export function createMediaQuery(breakpoint: BreakpointKey, type: 'min' | 'max' = 'min'): string {
  const value = BREAKPOINTS[breakpoint];
  return `(${type}-width: ${value}px)`;
}

/** 常用媒体查询预设 */
export const MEDIA_QUERIES = {
  // 断点
  sm: createMediaQuery('sm'),
  md: createMediaQuery('md'),
  lg: createMediaQuery('lg'),
  xl: createMediaQuery('xl'),
  '2xl': createMediaQuery('2xl'),
  
  // 反向断点
  'not-sm': createMediaQuery('sm', 'max'),
  'not-md': createMediaQuery('md', 'max'),
  'not-lg': createMediaQuery('lg', 'max'),
  'not-xl': createMediaQuery('xl', 'max'),
  
  // 组合
  'sm-to-md': `(min-width: ${BREAKPOINTS.sm}px) and (max-width: ${BREAKPOINTS.md - 1}px)`,
  'md-to-lg': `(min-width: ${BREAKPOINTS.md}px) and (max-width: ${BREAKPOINTS.lg - 1}px)`,
  'lg-to-xl': `(min-width: ${BREAKPOINTS.lg}px) and (max-width: ${BREAKPOINTS.xl - 1}px)`,
  
  // 特殊查询
  'prefers-reduced-motion': '(prefers-reduced-motion: reduce)',
  'prefers-color-scheme-dark': '(prefers-color-scheme: dark)',
  'prefers-color-scheme-light': '(prefers-color-scheme: light)',
  'hover': '(hover: hover)',
  'pointer-fine': '(pointer: fine)',
  'pointer-coarse': '(pointer: coarse)',
  'orientation-portrait': '(orientation: portrait)',
  'orientation-landscape': '(orientation: landscape)',
  'print': 'print',
  'screen': 'screen',
} as const;

export type MediaQueryKey = keyof typeof MEDIA_QUERIES;

// ============================================================
// useMediaQuery Hook
// ============================================================

/** 单个媒体查询 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);

  useEffect(() => {
    // 服务端渲染时返回 false
    if (typeof window === 'undefined') return;

    const mediaQueryList = window.matchMedia(query);
    setMatches(mediaQueryList.matches);

    const handler = (event: MediaQueryListEvent) => {
      setMatches(event.matches);
    };

    // 现代浏览器
    if (mediaQueryList.addEventListener) {
      mediaQueryList.addEventListener('change', handler);
    } else {
      // 旧版 Safari
      mediaQueryList.addListener(handler);
    }

    return () => {
      if (mediaQueryList.removeEventListener) {
        mediaQueryList.removeEventListener('change', handler);
      } else {
        mediaQueryList.removeListener(handler);
      }
    };
  }, [query]);

  return matches;
}

/** 多个媒体查询（返回对象） */
export function useMediaQueries(queries: Record<string, string>): Record<string, boolean> {
  const [matches, setMatches] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const mediaQueryLists = Object.entries(queries).map((entry) => {
      const [key, query] = entry;
      return { key, mql: window.matchMedia(query) };
    });

    // 初始化
    const initialMatches: Record<string, boolean> = {};
    mediaQueryLists.forEach(({ key, mql }) => {
      initialMatches[key] = mql.matches;
    });
    setMatches(initialMatches);

    const handlers = mediaQueryLists.map(({ key, mql }) => {
      const handler = (event: MediaQueryListEvent) => {
        setMatches(prev => ({ ...prev, [key]: event.matches }));
      };

      if (mql.addEventListener) {
        mql.addEventListener('change', handler);
      } else {
        mql.addListener(handler);
      }

      return { key, mql, handler };
    });

    return () => {
      handlers.forEach(({ mql, handler }) => {
        if (mql.removeEventListener) {
          mql.removeEventListener('change', handler);
        } else {
          mql.removeListener(handler);
        }
      });
    };
  }, [JSON.stringify(queries)]);

  return matches;
}

/** 断点 Hook（返回当前匹配的最大断点） */
export function useBreakpoint(): BreakpointKey | null {
  const matches = useMediaQueries({
    sm: MEDIA_QUERIES.sm,
    md: MEDIA_QUERIES.md,
    lg: MEDIA_QUERIES.lg,
    xl: MEDIA_QUERIES.xl,
    '2xl': MEDIA_QUERIES['2xl'],
  });

  // 从大到小检查
  const breakpoints: BreakpointKey[] = ['2xl', 'xl', 'lg', 'md', 'sm'];
  for (const bp of breakpoints) {
    if (matches[bp]) return bp;
  }
  return null;
}

/** 是否为移动端 */
export function useIsMobile(breakpoint: BreakpointKey = 'md'): boolean {
  const query = createMediaQuery(breakpoint, 'max');
  return useMediaQuery(query);
}

/** 是否为平板 */
export function useIsTablet(): boolean {
  const md = useMediaQuery(MEDIA_QUERIES.md);
  const lg = useMediaQuery(MEDIA_QUERIES.lg);
  return md && !lg;
}

/** 是否为桌面端 */
export function useIsDesktop(breakpoint: BreakpointKey = 'lg'): boolean {
  const query = createMediaQuery(breakpoint);
  return useMediaQuery(query);
}

/** prefers-reduced-motion */
export function useReducedMotion(): boolean {
  return useMediaQuery(MEDIA_QUERIES['prefers-reduced-motion']);
}

/** prefers-color-scheme */
export function useColorScheme(): 'dark' | 'light' | 'no-preference' {
  const isDark = useMediaQuery(MEDIA_QUERIES['prefers-color-scheme-dark']);
  const isLight = useMediaQuery(MEDIA_QUERIES['prefers-color-scheme-light']);
  
  if (isDark) return 'dark';
  if (isLight) return 'light';
  return 'no-preference';
}

/** hover 支持 */
export function useCanHover(): boolean {
  return useMediaQuery(MEDIA_QUERIES.hover);
}

/** 精确指针 */
export function usePointerType(): 'fine' | 'coarse' | 'none' {
  const fine = useMediaQuery(MEDIA_QUERIES['pointer-fine']);
  const coarse = useMediaQuery(MEDIA_QUERIES['pointer-coarse']);
  
  if (fine) return 'fine';
  if (coarse) return 'coarse';
  return 'none';
}

// ============================================================
// 组合式响应式值 Hook
// ============================================================

/** 根据断点返回响应式值 */
export function useResponsiveValue<T>(values: Partial<Record<BreakpointKey, T>>, defaultValue: T): T {
  const breakpoint = useBreakpoint();
  
  if (!breakpoint) return defaultValue;
  
  // 从当前断点向下查找
  const breakpointOrder: BreakpointKey[] = ['2xl', 'xl', 'lg', 'md', 'sm'];
  const currentIndex = breakpointOrder.indexOf(breakpoint);
  
  for (let i = currentIndex; i < breakpointOrder.length; i++) {
    const bp = breakpointOrder[i];
    if (values[bp] !== undefined) {
      return values[bp]!;
    }
  }
  
  return defaultValue;
}

/** 响应式 className 生成 */
export function useResponsiveClassName(
  classNames: Partial<Record<BreakpointKey, string>>,
  baseClassName = ''
): string {
  const breakpoint = useBreakpoint();
  
  let result = baseClassName;
  
  if (breakpoint) {
    const breakpointOrder: BreakpointKey[] = ['2xl', 'xl', 'lg', 'md', 'sm'];
    const currentIndex = breakpointOrder.indexOf(breakpoint);
    
    for (let i = currentIndex; i < breakpointOrder.length; i++) {
      const bp = breakpointOrder[i];
      if (classNames[bp]) {
        result += ` ${classNames[bp]}`;
        break;
      }
    }
  }
  
  return result.trim();
}

