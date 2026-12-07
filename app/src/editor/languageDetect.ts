import hljs from 'highlight.js/lib/core';
import cpp from 'highlight.js/lib/languages/cpp';
import go from 'highlight.js/lib/languages/go';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import python from 'highlight.js/lib/languages/python';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';

export type SupportedCodeLang =
  | 'cpp'
  | 'rust'
  | 'python'
  | 'java'
  | 'javascript'
  | 'typescript'
  | 'sql'
  | 'go';

export const SUPPORTED_CODE_LANGS: readonly SupportedCodeLang[] = [
  'cpp',
  'rust',
  'python',
  'java',
  'javascript',
  'typescript',
  'sql',
  'go',
];

export const CODE_LANG_LABELS: Record<SupportedCodeLang, string> = {
  cpp: 'C++',
  rust: 'Rust',
  python: 'Python',
  java: 'Java',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  sql: 'SQL',
  go: 'Go',
};

hljs.registerLanguage('cpp', cpp);
hljs.registerLanguage('rust', rust);
hljs.registerLanguage('python', python);
hljs.registerLanguage('java', java);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('go', go);

const LANG_ALIAS_MAP: Record<string, SupportedCodeLang> = {
  cpp: 'cpp',
  'c++': 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hh: 'cpp',
  c: 'cpp',
  'cuda-cpp': 'cpp',
  rust: 'rust',
  rs: 'rust',
  python: 'python',
  py: 'python',
  java: 'java',
  javascript: 'javascript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  javascriptreact: 'javascript',
  typescript: 'typescript',
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  typescriptreact: 'typescript',
  sql: 'sql',
  sqlite: 'sql',
  postgres: 'sql',
  postgresql: 'sql',
  mysql: 'sql',
  plsql: 'sql',
  go: 'go',
  golang: 'go',
};

export function normalizeCodeLanguage(
  raw: string | null | undefined,
): SupportedCodeLang | null {
  if (!raw) {
    return null;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized.length === 0) {
    return null;
  }
  return LANG_ALIAS_MAP[normalized] ?? null;
}

export function parseVsCodeClipboardMode(raw: string | null): string | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'mode' in parsed &&
      typeof (parsed as { mode?: unknown }).mode === 'string'
    ) {
      const mode = (parsed as { mode: string }).mode.trim();
      return mode.length > 0 ? mode : null;
    }
    return null;
  } catch {
    return null;
  }
}

export function detectCodeLanguage(
  code: string,
  vscodeHint: string | null,
  fallbackLang: string,
): SupportedCodeLang {
  const fromHint = normalizeCodeLanguage(vscodeHint);
  if (fromHint !== null) {
    return fromHint;
  }

  if (code.trim().length > 0) {
    const auto = hljs.highlightAuto(code, [...SUPPORTED_CODE_LANGS]);
    if (auto.relevance > 0) {
      const detected = normalizeCodeLanguage(auto.language);
      if (detected !== null) {
        return detected;
      }
    }
  }

  return normalizeCodeLanguage(fallbackLang) ?? 'cpp';
}
