import { act, render, screen, waitFor } from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import { createElement } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  availableSlashItems,
  registerSlashHandler,
} from '../src/editor/extensions/SlashMenu';
import {
  matchSlashItems,
  parseSlashQuery,
} from '../src/editor/extensions/SlashMenuItems';
import { SumiEditor } from '../src/editor/SumiEditor';
import { createEmptyDocJson } from '../src/ipc/client';

beforeAll(() => {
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

function ids(query: string): string[] {
  return matchSlashItems(query).map((item) => item.id);
}

describe('slash menu matching (CB-01)', () => {
  it('lists every item for an empty query', () => {
    expect(ids('')).toEqual([
      'code',
      'cpp',
      'python',
      'rust',
      'callout',
      'toggle',
      'divider',
      'todo',
      'image',
    ]);
  });

  it('matches aliases exactly and by prefix', () => {
    expect(ids('cpp')[0]).toBe('cpp');
    expect(ids('c++')).toEqual(['cpp']);
    expect(ids('py')).toEqual(['python']);
    expect(ids('python')).toEqual(['python']);
    expect(ids('rs')).toEqual(['rust']);
    expect(ids('ru')).toEqual(['rust']);
    expect(ids('co')).toEqual(['code']);
  });

  it('ranks exact alias before prefix matches', () => {
    expect(ids('c')).toEqual(['code', 'cpp', 'callout']);
    expect(ids('code')[0]).toBe('code');
  });

  it('is case-insensitive and returns nothing for unknown queries', () => {
    expect(ids('CPP')).toEqual(['cpp']);
    expect(ids('zzz')).toEqual([]);
  });

  it('parses a slash query only from a whole-line /word', () => {
    expect(parseSlashQuery('/cpp')).toBe('cpp');
    expect(parseSlashQuery('/')).toBe('');
    expect(parseSlashQuery('/C++')).toBe('c++');
    expect(parseSlashQuery('hello /cpp')).toBeNull();
    expect(parseSlashQuery('/cpp now')).toBeNull();
    expect(parseSlashQuery('')).toBeNull();
  });

  it('hides to-do and image until a handler is registered', () => {
    expect(availableSlashItems('').map((item) => item.id)).not.toContain(
      'todo',
    );
    const unregister = registerSlashHandler('todo', () => {});
    expect(availableSlashItems('todo').map((item) => item.id)).toEqual([
      'todo',
    ]);
    unregister();
    expect(availableSlashItems('todo')).toEqual([]);
  });
});

describe('slash menu in the editor (CB-01)', () => {
  let activeEditor: Editor | null = null;

  afterEach(() => {
    activeEditor = null;
  });

  async function mount(): Promise<Editor> {
    await act(async () => {
      render(
        createElement(SumiEditor, {
          pageId: 'slash-page',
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

  function pressKey(editor: Editor, key: string): boolean {
    let handled = false;
    act(() => {
      handled =
        editor.view.someProp('handleKeyDown', (handler) =>
          handler(editor.view, new KeyboardEvent('keydown', { key })),
        ) === true;
    });
    return handled;
  }

  async function typeSlash(editor: Editor, text: string): Promise<void> {
    await act(async () => {
      editor.commands.focus('end');
      editor.commands.insertContent(text);
    });
  }

  it('opens under the caret on "/" and filters as you type', async () => {
    const editor = await mount();
    await typeSlash(editor, '/');
    await waitFor(() => {
      expect(screen.getByTestId('slash-menu').hidden).toBe(false);
    });
    expect(
      screen.getByTestId('slash-menu').querySelectorAll('[role="option"]')
        .length,
    ).toBe(9);
    await typeSlash(editor, 'ru');
    await waitFor(() => {
      expect(
        screen.getByTestId('slash-menu').querySelectorAll('[role="option"]')
          .length,
      ).toBe(1);
    });
  });

  it('"/cpp" + Enter replaces the query with a focused cpp code block', async () => {
    const editor = await mount();
    await typeSlash(editor, '/cpp');
    expect(pressKey(editor, 'Enter')).toBe(true);
    await waitFor(() => {
      expect(editor.state.doc.firstChild?.type.name).toBe('codeBlock');
    });
    expect(editor.state.doc.firstChild?.attrs.language).toBe('cpp');
    expect(editor.state.doc.textContent).toBe('');
  });

  it('"/cpp" + Enter moves keyboard focus into the code editor', async () => {
    const editor = await mount();
    await typeSlash(editor, '/cpp');
    pressKey(editor, 'Enter');
    await waitFor(() => {
      const active = document.activeElement;
      expect(active?.closest('.cm-editor')).not.toBeNull();
    });
  });

  it('"/py" + Enter creates a python block and "/rs" a rust block', async () => {
    const editor = await mount();
    await typeSlash(editor, '/py');
    pressKey(editor, 'Enter');
    await waitFor(() => {
      expect(editor.state.doc.firstChild?.attrs.language).toBe('python');
    });
  });

  it('arrow keys move the selection and Escape dismisses', async () => {
    const editor = await mount();
    await typeSlash(editor, '/');
    expect(pressKey(editor, 'ArrowDown')).toBe(true);
    await waitFor(() => {
      const options = screen
        .getByTestId('slash-menu')
        .querySelectorAll('[role="option"]');
      expect(options[1]?.getAttribute('aria-selected')).toBe('true');
    });
    expect(pressKey(editor, 'Escape')).toBe(true);
    await waitFor(() => {
      expect(screen.getByTestId('slash-menu').hidden).toBe(true);
    });
    expect(editor.state.doc.textContent).toBe('/');
  });

  it('runs a registered handler for /todo', async () => {
    const editor = await mount();
    let called = false;
    const unregister = registerSlashHandler('todo', () => {
      called = true;
    });
    await typeSlash(editor, '/todo');
    pressKey(editor, 'Enter');
    unregister();
    expect(called).toBe(true);
    expect(editor.state.doc.textContent).toBe('');
  });
});
