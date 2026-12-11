import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import { createElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { insertCodeBlockWithText } from '../src/editor/extensions/BlockActions';
import { looksLikeCode } from '../src/editor/extensions/CodePasteHeuristic';
import { SumiEditor } from '../src/editor/SumiEditor';
import { createEmptyDocJson } from '../src/ipc/client';

beforeAll(() => {
  if (typeof ClipboardEvent === 'undefined') {
    vi.stubGlobal(
      'ClipboardEvent',
      class extends Event {
        clipboardData = null;
      },
    );
  }
  const zeroRect = {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    toJSON: () => ({}),
  };
  Range.prototype.getClientRects = () =>
    ({
      length: 0,
      item: () => null,
      [Symbol.iterator]: function* () {},
    }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => zeroRect as DOMRect;
});

describe('looksLikeCode (CB-04)', () => {
  it('rejects single lines and prose', () => {
    expect(looksLikeCode('int x = 1;')).toBe(false);
    expect(
      looksLikeCode('Hello there.\nThis is a normal note about my day.'),
    ).toBe(false);
  });

  it('accepts brace and indentation based code', () => {
    expect(looksLikeCode('int main() {\n  return 0;\n}')).toBe(true);
    expect(looksLikeCode('def add(a, b):\n    return a + b')).toBe(true);
    expect(looksLikeCode('fn main() {\n    let x = 1;\n}')).toBe(true);
  });

  it('accepts any multi-line text when vscode-editor-data is present', () => {
    expect(looksLikeCode('one\ntwo', true)).toBe(true);
    expect(looksLikeCode('one', true)).toBe(false);
  });
});

describe('code box (CB-02, CB-03, CB-04)', () => {
  let activeEditor: Editor | null = null;

  afterEach(() => {
    activeEditor = null;
    vi.restoreAllMocks();
  });

  async function mount(): Promise<Editor> {
    await act(async () => {
      render(
        createElement(SumiEditor, {
          pageId: 'code-page',
          docJson: createEmptyDocJson(''),
          onDocChange: () => {},
          onEditorReady: (ed) => {
            activeEditor = ed;
          },
        }),
      );
    });
    await waitFor(() => expect(activeEditor).not.toBeNull());
    return activeEditor as Editor;
  }

  it('shows a header with the language, copy and updates language attrs', async () => {
    const editor = await mount();
    await act(async () => {
      insertCodeBlockWithText(editor, 'fn main() {}', 'rust');
    });
    await waitFor(() =>
      expect(screen.getByTestId('codeblock-header')).toBeTruthy(),
    );
    const select = screen.getByTestId(
      'codeblock-lang-select',
    ) as HTMLSelectElement;
    expect(select.value).toBe('rust');
    await act(async () => {
      fireEvent.change(select, { target: { value: 'python' } });
    });
    await waitFor(() => {
      expect(
        screen.getByTestId('code-block-node').getAttribute('data-language'),
      ).toBe('python');
    });
    expect(editor.state.doc.firstChild?.attrs.language).toBe('python');
  });

  it('copies code through navigator.clipboard', async () => {
    const editor = await mount();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    await act(async () => {
      insertCodeBlockWithText(editor, 'let a = 1;', 'rust');
    });
    await waitFor(() =>
      expect(screen.getByTestId('codeblock-copy-btn')).toBeTruthy(),
    );
    await act(async () => {
      fireEvent.click(screen.getByTestId('codeblock-copy-btn'));
    });
    expect(writeText).toHaveBeenCalledWith('let a = 1;');
  });

  it('offers to convert a pasted code range and Enter converts it', async () => {
    const editor = await mount();
    const code = 'int main() {\n  return 0;\n}';
    await act(async () => {
      editor.commands.focus('end');
      editor.view.pasteText(code);
    });
    await waitFor(() => {
      expect(screen.getByTestId('paste-code-prompt').hidden).toBe(false);
    });
    expect(editor.state.doc.firstChild?.type.name).not.toBe('codeBlock');

    act(() => {
      editor.view.someProp('handleKeyDown', (handler) =>
        handler(editor.view, new KeyboardEvent('keydown', { key: 'Enter' })),
      );
    });
    await waitFor(() => {
      expect(editor.state.doc.firstChild?.type.name).toBe('codeBlock');
    });
    expect(editor.state.doc.firstChild?.textContent).toBe(code);
    expect(screen.getByTestId('paste-code-prompt').hidden).toBe(true);
  });

  it('dismisses the paste prompt on any other key', async () => {
    const editor = await mount();
    await act(async () => {
      editor.commands.focus('end');
      editor.view.pasteText('if (x) {\n  y();\n}');
    });
    await waitFor(() => {
      expect(screen.getByTestId('paste-code-prompt').hidden).toBe(false);
    });
    act(() => {
      editor.view.someProp('handleKeyDown', (handler) =>
        handler(editor.view, new KeyboardEvent('keydown', { key: 'Escape' })),
      );
    });
    await waitFor(() => {
      expect(screen.getByTestId('paste-code-prompt').hidden).toBe(true);
    });
    expect(editor.state.doc.firstChild?.type.name).not.toBe('codeBlock');
  });

  it('highlights #include preprocessor directives in purple for cpp', async () => {
    const editor = await mount();
    await act(async () => {
      insertCodeBlockWithText(
        editor,
        '#include <vector>\nint main() {}',
        'cpp',
      );
    });
    await waitFor(() => {
      const host = screen.getByTestId('codeblock-cm-host');
      const spans = Array.from(host.querySelectorAll('span'));
      const includeSpan = spans.find((span) =>
        (span.textContent ?? '').includes('#include'),
      );
      expect(includeSpan).toBeTruthy();
      const color = includeSpan
        ? window.getComputedStyle(includeSpan).color
        : '';
      expect(color === '#c586c0' || color === 'rgb(197, 134, 192)').toBe(true);
    });
  });
});
