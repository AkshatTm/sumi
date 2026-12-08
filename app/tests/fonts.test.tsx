import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyNotebookFonts,
  availablePageFonts,
  CODE_FONTS,
  isFontInstalled,
  PAGE_FONTS,
} from '../src/fonts';
import {
  createNotebook,
  getNotebookFonts,
  resetMemoryIpcAdapter,
} from '../src/ipc/client';
import { NotebookSettings } from '../src/settings/NotebookSettings';

function mockFontCheck(installed: boolean) {
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { check: vi.fn(() => true) },
  });
  const context = {
    font: '',
    measureText(this: { font: string }) {
      const usesCandidate = this.font.includes('"');
      return { width: installed && usesCandidate ? 120 : 100 };
    },
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    context as never,
  );
}

describe('Phase 7: fonts', () => {
  beforeEach(() => {
    resetMemoryIpcAdapter();
  });

  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(document, 'fonts');
    vi.restoreAllMocks();
    document.documentElement.removeAttribute('style');
  });

  it('lists the ten page fonts and two code fonts', () => {
    expect(PAGE_FONTS).toHaveLength(10);
    expect(CODE_FONTS.map((font) => font.id)).toEqual([
      'Cascadia Code',
      'JetBrains Mono',
    ]);
  });

  it('treats fonts as not installed when the API is missing', () => {
    expect(isFontInstalled('Anything')).toBe(false);
  });

  it('hides SF Pro Display when it is not installed', () => {
    mockFontCheck(false);
    const ids = availablePageFonts().map((font) => font.id);
    expect(ids).not.toContain('SF Pro Display');
    expect(ids).toContain('Inter');
  });

  it('shows SF Pro Display when it is installed', () => {
    mockFontCheck(true);
    expect(availablePageFonts().map((font) => font.id)).toContain(
      'SF Pro Display',
    );
  });

  it('applyNotebookFonts sets the CSS custom properties', () => {
    applyNotebookFonts({ fontFamily: 'Lora', codeFont: 'JetBrains Mono' });
    const style = document.documentElement.style;
    expect(style.getPropertyValue('--font-page')).toContain('Lora');
    expect(style.getPropertyValue('--font-code')).toContain('JetBrains Mono');
  });

  it('NotebookSettings saves a changed page font through ipc', async () => {
    const notebookId = await createNotebook('Physics');
    render(
      createElement(NotebookSettings, {
        open: true,
        onClose: () => undefined,
        notebookId,
      }),
    );
    const select = await screen.findByTestId('notebook-page-font');
    fireEvent.change(select, { target: { value: 'Lora' } });
    await waitFor(async () => {
      expect((await getNotebookFonts(notebookId)).fontFamily).toBe('Lora');
    });
    expect(
      document.documentElement.style.getPropertyValue('--font-page'),
    ).toContain('Lora');
  });
});
