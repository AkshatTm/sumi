import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { COMMAND_REGISTRY, DEFAULT_KEYMAP } from '../src/app/commands';
import keymapJson from '../src/app/keymap.default.json';
import { getPage, resetMemoryIpcAdapter } from '../src/ipc/client';
import { useEditorUiStore } from '../src/stores/editorUiStore';
import { useModeStore } from '../src/stores/modeStore';
import { usePageStore } from '../src/stores/pageStore';
import { useSizeStore } from '../src/stores/sizeStore';
import { useTreeStore } from '../src/stores/treeStore';
import { createSyntheticPointerEvent } from './helpers/pointerEvents';

describe('Command registry, overlays, templates, and IN-01 over Tiptap', () => {
  beforeEach(() => {
    resetMemoryIpcAdapter();
    useEditorUiStore.getState().reset();
    useModeStore.getState().reset();
    useSizeStore.getState().reset();
    useTreeStore.getState().reset();
    usePageStore.getState().reset();
  });

  afterEach(() => {
    vi.useRealTimers();
    resetMemoryIpcAdapter();
  });

  it('maintains 1:1 parity across keymap.default.json, COMMAND_REGISTRY, CommandPalette, and CheatSheet', async () => {
    const keymapIds = Object.keys(keymapJson).sort();
    const registryIds = COMMAND_REGISTRY.map((c) => c.id).sort();
    expect(registryIds).toEqual(keymapIds);
    for (const cmd of COMMAND_REGISTRY) {
      expect(cmd.shortcut).toBe(DEFAULT_KEYMAP[cmd.id]);
      expect(cmd.shortcut.length).toBeGreaterThan(0);
    }

    await act(async () => {
      render(createElement(App));
    });
    await waitFor(() => {
      expect(screen.getByTestId('page-body-editor')).toBeTruthy();
    });

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: '`',
          code: 'Backquote',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    await waitFor(() => {
      expect(screen.getByTestId('command-palette')).toBeTruthy();
    });
    const palette = screen.getByTestId('command-palette');
    expect(palette.style.width).toBe('560px');

    for (const cmd of COMMAND_REGISTRY) {
      expect(screen.getByTestId(`palette-item-${cmd.id}`)).toBeTruthy();
    }

    const paletteInput = screen.getByTestId('command-palette-input');
    act(() => {
      fireEvent.change(paletteInput, { target: { value: 'Toggle Divider' } });
    });

    act(() => {
      fireEvent.change(paletteInput, { target: { value: 'Insert Divider' } });
    });
    await waitFor(() => {
      expect(screen.getByTestId('palette-item-block.divider')).toBeTruthy();
    });
    act(() => {
      fireEvent.click(screen.getByTestId('palette-item-block.divider'));
    });

    await waitFor(() => {
      expect(screen.queryByTestId('command-palette')).toBeNull();
      expect(screen.getByTestId('divider-block')).toBeTruthy();
    });
  });

  it('NV-09: shows CheatSheet after holding Ctrl for 1000 ms, dismisses on keyup, and cancels if another key is pressed', async () => {
    await act(async () => {
      render(createElement(App));
    });
    await waitFor(() => {
      expect(screen.getByTestId('page-body-editor')).toBeTruthy();
    });

    vi.useFakeTimers();

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Control',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      vi.advanceTimersByTime(999);
    });
    expect(screen.queryByTestId('cheat-sheet-overlay')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByTestId('cheat-sheet-overlay')).toBeTruthy();
    for (const cmd of COMMAND_REGISTRY) {
      expect(screen.getByTestId(`cheat-sheet-item-${cmd.id}`)).toBeTruthy();
    }

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keyup', {
          key: 'Control',
          ctrlKey: false,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(screen.queryByTestId('cheat-sheet-overlay')).toBeNull();

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Control',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      vi.advanceTimersByTime(500);
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'n',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      vi.advanceTimersByTime(600);
    });
    expect(screen.queryByTestId('cheat-sheet-overlay')).toBeNull();
  });

  it('BL-05: handles Ctrl+Shift+A -> C callout chord and times out after 2000 ms', async () => {
    await act(async () => {
      render(createElement(App));
    });
    await waitFor(() => {
      expect(useEditorUiStore.getState().activeEditor).not.toBeNull();
    });

    vi.useFakeTimers();

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'A',
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(screen.getByTestId('chord-indicator-pill').textContent).toContain(
      'Ctrl+Shift+A',
    );

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'c',
          bubbles: true,
          cancelable: true,
        }),
      );
      await Promise.resolve();
    });
    expect(screen.queryByTestId('chord-indicator-pill')).toBeNull();
    expect(
      screen.getByTestId('callout-block').getAttribute('data-callout-kind'),
    ).toBe('complexity');

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'A',
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(screen.getByTestId('chord-indicator-pill')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.queryByTestId('chord-indicator-pill')).toBeNull();
  });

  it('PG-03: Ctrl+Shift+N opens TemplatePicker, creates Quick Sort page from Algorithm topic with fresh ULIDs, and edits templates in DB', async () => {
    await act(async () => {
      render(createElement(App));
    });
    await waitFor(() => {
      expect(screen.getByTestId('page-title-input')).toBeTruthy();
    });

    const initialPageId = usePageStore.getState().activePage?.id ?? '';

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'N',
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    await waitFor(() => {
      expect(screen.getByTestId('template-picker')).toBeTruthy();
      expect(screen.getByTestId('template-item-algorithm')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('template-item-algorithm'));
    });

    await waitFor(() => {
      expect(screen.queryByTestId('template-picker')).toBeNull();
      const activeId = usePageStore.getState().activePage?.id ?? '';
      expect(activeId).not.toBe(initialPageId);
      expect(usePageStore.getState().activePage?.template).toBe('algorithm');
    });

    const newPageId = usePageStore.getState().activePage?.id ?? '';
    const persisted = await getPage(newPageId);
    const parsedDoc = JSON.parse(persisted.docJson) as {
      content: Array<{ type: string; attrs: { id: string } }>;
    };
    expect(parsedDoc.content.map((b) => b.type)).toEqual([
      'paragraph',
      'callout',
      'paragraph',
      'codeBlock',
      'callout',
      'callout',
      'toggle',
    ]);
    expect(parsedDoc.content[0]?.attrs.id).not.toBe(
      '01J00000000000000000000201',
    );

    const titleInput = screen.getByTestId(
      'page-title-input',
    ) as HTMLInputElement;
    await waitFor(() => {
      expect(document.activeElement).toBe(titleInput);
    });

    act(() => {
      fireEvent.change(titleInput, { target: { value: 'Quick Sort Topic' } });
    });
    expect(usePageStore.getState().activePage?.title).toBe('Quick Sort Topic');

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'N',
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await waitFor(() => {
      expect(screen.getByTestId('new-template-btn')).toBeTruthy();
    });

    act(() => {
      fireEvent.click(screen.getByTestId('new-template-btn'));
    });
    fireEvent.change(screen.getByTestId('template-editor-name'), {
      target: { value: 'DP Pattern' },
    });
    fireEvent.change(screen.getByTestId('template-editor-id'), {
      target: { value: 'dp-pattern' },
    });
    fireEvent.change(screen.getByTestId('template-editor-json'), {
      target: {
        value: JSON.stringify({
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              attrs: { id: '01J00000000000000000000901', level: 3 },
              content: [{ type: 'text', text: 'State Transition' }],
            },
          ],
        }),
      },
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId('template-editor-save'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('template-item-dp-pattern')).toBeTruthy();
    });
  });

  it('IN-01: pen events over Tiptap editor, CodeBlock, Callout, and Toggle never focus or move selection', async () => {
    await act(async () => {
      render(createElement(App));
    });
    await waitFor(() => {
      expect(useEditorUiStore.getState().activeEditor).not.toBeNull();
    });

    const editor = useEditorUiStore.getState().activeEditor as Editor;
    await act(async () => {
      editor.commands.setContent({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { id: 'p-1', level: 1 },
            content: [{ type: 'text', text: 'Typed note' }],
          },
          {
            type: 'codeBlock',
            attrs: { id: 'c-1', language: 'cpp', collapsed: false },
            content: [{ type: 'text', text: 'int x = 1;' }],
          },
          {
            type: 'callout',
            attrs: { id: 'ca-1', kind: 'key' },
            content: [
              {
                type: 'paragraph',
                attrs: { id: 'p-2', level: 1 },
                content: [{ type: 'text', text: 'Invariant' }],
              },
            ],
          },
          {
            type: 'toggle',
            attrs: { id: 't-1', open: false, summary: 'Details' },
            content: [
              {
                type: 'paragraph',
                attrs: { id: 'p-3', level: 1 },
                content: [{ type: 'text', text: 'Hidden' }],
              },
            ],
          },
        ],
      });
      editor.commands.setTextSelection(2);
    });

    await waitFor(() => {
      expect(screen.getByTestId('toggle-chevron-btn')).toBeTruthy();
      expect(screen.getByTestId('codeblock-lang-select')).toBeTruthy();
      expect(screen.getByTestId('callout-kind-select')).toBeTruthy();
    });

    const initialSelectionFrom = editor.state.selection.from;
    const editorEl = screen.getByTestId('page-body-editor');
    const toggleBtn = screen.getByTestId('toggle-chevron-btn');
    const codeSelect = screen.getByTestId('codeblock-lang-select');
    const calloutSelect = screen.getByTestId('callout-kind-select');

    for (const target of [editorEl, toggleBtn, codeSelect, calloutSelect]) {
      const penDown = createSyntheticPointerEvent('pointerdown', {
        pointerType: 'pen',
        buttons: 1,
        pressure: 0.7,
        clientX: 120,
        clientY: 120,
      });
      target.dispatchEvent(penDown);
      expect(penDown.defaultPrevented).toBe(true);
    }

    expect(document.activeElement).not.toBe(editorEl);
    expect(document.activeElement).not.toBe(toggleBtn);
    expect(document.activeElement).not.toBe(codeSelect);
    expect(document.activeElement).not.toBe(calloutSelect);
    expect(editor.state.selection.from).toBe(initialSelectionFrom);
    expect(screen.getByTestId('toggle-block').getAttribute('data-open')).toBe(
      'false',
    );
  });
});
