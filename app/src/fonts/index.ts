import '@fontsource-variable/inter';
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/500.css';
import '@fontsource/poppins/600.css';
import '@fontsource/roboto/400.css';
import '@fontsource/roboto/500.css';
import '@fontsource/roboto/600.css';
import '@fontsource/manrope/400.css';
import '@fontsource/manrope/500.css';
import '@fontsource/manrope/600.css';
import '@fontsource/dm-sans/400.css';
import '@fontsource/dm-sans/500.css';
import '@fontsource/dm-sans/600.css';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/lora/400.css';
import '@fontsource/lora/500.css';
import '@fontsource/lora/600.css';
import '@fontsource/source-serif-4/400.css';
import '@fontsource/source-serif-4/500.css';
import '@fontsource/source-serif-4/600.css';
import '@fontsource/libre-baskerville/400.css';
import '@fontsource/libre-baskerville/500.css';
import '@fontsource/libre-baskerville/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';

export interface FontOption {
  id: string;
  label: string;
  stack: string;
  systemOnly: boolean;
}

export interface NotebookFontChoice {
  fontFamily: string;
  codeFont: string;
}

export const DEFAULT_PAGE_FONT = 'Inter';
export const DEFAULT_CODE_FONT = 'Cascadia Code';

export const PAGE_FONTS: readonly FontOption[] = [
  {
    id: 'Inter',
    label: 'Inter',
    stack: '"Inter Variable", "Segoe UI Variable Text", "Segoe UI", sans-serif',
    systemOnly: false,
  },
  {
    id: 'Baskerville Old Face',
    label: 'Baskerville Old Face',
    stack: '"Baskerville Old Face", "Libre Baskerville", Georgia, serif',
    systemOnly: false,
  },
  {
    id: 'Poppins',
    label: 'Poppins',
    stack: '"Poppins", "Segoe UI", sans-serif',
    systemOnly: false,
  },
  {
    id: 'Roboto',
    label: 'Roboto',
    stack: '"Roboto", "Segoe UI", sans-serif',
    systemOnly: false,
  },
  {
    id: 'Manrope',
    label: 'Manrope',
    stack: '"Manrope", "Segoe UI", sans-serif',
    systemOnly: false,
  },
  {
    id: 'DM Sans',
    label: 'DM Sans',
    stack: '"DM Sans", "Segoe UI", sans-serif',
    systemOnly: false,
  },
  {
    id: 'IBM Plex Sans',
    label: 'IBM Plex Sans',
    stack: '"IBM Plex Sans", "Segoe UI", sans-serif',
    systemOnly: false,
  },
  {
    id: 'Lora',
    label: 'Lora',
    stack: '"Lora", Georgia, serif',
    systemOnly: false,
  },
  {
    id: 'Source Serif 4',
    label: 'Source Serif 4',
    stack: '"Source Serif 4", Georgia, serif',
    systemOnly: false,
  },
  {
    id: 'SF Pro Display',
    label: 'SF Pro Display',
    stack: '"SF Pro Display", "Segoe UI Variable Text", "Segoe UI", sans-serif',
    systemOnly: true,
  },
];

export const CODE_FONTS: readonly FontOption[] = [
  {
    id: 'Cascadia Code',
    label: 'Cascadia Code',
    stack: '"Cascadia Code", "Cascadia Mono", Consolas, monospace',
    systemOnly: true,
  },
  {
    id: 'JetBrains Mono',
    label: 'JetBrains Mono',
    stack: '"JetBrains Mono", Consolas, monospace',
    systemOnly: false,
  },
];

const FONT_PROBE_TEXT = 'mmmmmmmmmwwwwwwwiiiiilll0123456789';
const FONT_PROBE_FALLBACKS = ['monospace', 'serif', 'sans-serif'] as const;

function probeContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') {
    return null;
  }
  try {
    return document.createElement('canvas').getContext('2d');
  } catch {
    return null;
  }
}

function probeWidth(
  context: CanvasRenderingContext2D,
  fontStack: string,
): number {
  context.font = `72px ${fontStack}`;
  return context.measureText(FONT_PROBE_TEXT).width;
}

export function isFontInstalled(name: string): boolean {
  const context = probeContext();
  if (!context) {
    return false;
  }
  return FONT_PROBE_FALLBACKS.some(
    (fallback) =>
      probeWidth(context, `"${name}", ${fallback}`) !==
      probeWidth(context, fallback),
  );
}

export function availablePageFonts(): FontOption[] {
  return PAGE_FONTS.filter(
    (font) => !font.systemOnly || isFontInstalled(font.label),
  );
}

function stackFor(
  options: readonly FontOption[],
  id: string,
  fallbackId: string,
): string {
  const found =
    options.find((option) => option.id === id) ??
    options.find((option) => option.id === fallbackId);
  return found?.stack ?? '';
}

export function applyNotebookFonts(fonts: NotebookFontChoice): void {
  const root = document.documentElement;
  const pageStack = stackFor(PAGE_FONTS, fonts.fontFamily, DEFAULT_PAGE_FONT);
  root.style.setProperty('--font-page', pageStack);
  root.style.setProperty(
    '--font-page-display',
    fonts.fontFamily === DEFAULT_PAGE_FONT
      ? '"Source Serif 4", Georgia, serif'
      : pageStack,
  );
  root.style.setProperty(
    '--font-code',
    stackFor(CODE_FONTS, fonts.codeFont, DEFAULT_CODE_FONT),
  );
}
