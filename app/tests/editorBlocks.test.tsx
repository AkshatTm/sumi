import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import { createElement, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pasteCodeIntoEditor } from '../src/app/commands';
import {
  deleteCurrentBlock,
  extractHeadings,
  insertCallout,
  insertCodeBlockWithText,
  insertDivider,
  insertToggle,
  moveCurrentBlock,
  setSizeLevel,
  stepSizeLevel,
} from '../src/editor/extensions/BlockActions';
import { SumiEditor } from '../src/editor/SumiEditor';
import { createEmptyDocJson } from '../src/ipc/client';
import type { HeadingRecord } from '../src/ipc/types';
import { useSizeStore } from '../src/stores/sizeStore';

function EditorHarness({
  initialDocJson,
  onReady,
  onChange,
}: {
  initialDocJson: string;
  onReady: (editor: Editor | null) => void;
  onChange?: (docJson: string, headings: HeadingRecord[]) => void;
}) {
  const [docJson, setDocJson] = useState(initialDocJson);
  return createElement(SumiEditor, {
    pageId: 'test-page-1',
    docJson,
    onDocChange: (nextJson, headings) => {
      setDocJson(nextJson);
      onChange?.(nextJson, headings);
    },
    onEditorReady: onReady,
  });
}

describe('SumiEditor and Tiptap blocks (SZ-01..04, BL-01..07)', () => {
  let activeEditor: Editor | null = null;

  beforeEach(() => {
    activeEditor = null;
    useSizeStore.getState().reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function mountEditor(
    initialDocJson = createEmptyDocJson('Initial line'),
    onChange?: (docJson: string, headings: HeadingRecord[]) => void,
  ): Promise<Editor> {
    await act(async () => {
      render(
        createElement(EditorHarness, {
          initialDocJson,
          onReady: (ed) => {
            activeEditor = ed;
          },
          ...(onChange ? { onChange } : {}),
        }),
      );
    });
    await waitFor(() => {
      expect(activeEditor).not.toBeNull();
    });
    return activeEditor as Editor;
  }

  it('SZ-01..SZ-04: sets/steps paragraph size levels, assigns unique ULIDs on split, and extracts TOC headings', async () => {
    const initialDoc = JSON.stringify({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { id: '01J00000000000000000000001', level: 1 },
          content: [{ type: 'text', text: 'Quick Sort' }],
        },
        {
          type: 'paragraph',
          attrs: { id: '01J00000000000000000000002', level: 1 },
          content: [{ type: 'text', text: 'Intuition' }],
        },
      ],
    });
    const editor = await mountEditor(initialDoc);

    act(() => {
      editor.commands.setTextSelection(2);
      setSizeLevel(editor, 3);
    });
    expect(useSizeStore.getState().level).toBe(3);
    expect(editor.state.doc.child(0).attrs.level).toBe(3);

    act(() => {
      editor.commands.setTextSelection(15);
      stepSizeLevel(editor, 1);
    });
    expect(useSizeStore.getState().level).toBe(2);
    expect(editor.state.doc.child(1).attrs.level).toBe(2);

    const headings = extractHeadings(editor.state.doc);
    expect(headings).toEqual([
      {
        blockId: '01J00000000000000000000001',
        level: 1,
        text: 'Quick Sort',
        position: 0,
      },
      {
        blockId: '01J00000000000000000000002',
        level: 2,
        text: 'Intuition',
        position: 1,
      },
    ]);

    act(() => {
      editor.commands.setTextSelection(6);
      editor.commands.splitBlock();
    });
    expect(editor.state.doc.childCount).toBe(3);
    const id0 = editor.state.doc.child(0).attrs.id as string;
    const id1 = editor.state.doc.child(1).attrs.id as string;
    expect(id0).toBeTruthy();
    expect(id1).toBeTruthy();
    expect(id1).not.toBe(id0);

    act(() => {
      editor.commands.undo();
    });
    expect(editor.state.doc.childCount).toBe(2);

    act(() => {
      editor.commands.undo();
    });
    expect(editor.state.doc.child(1).attrs.level).toBe(1);
  });

  it('BL-01: schema allows only Sumi block types and rejects disallowed blocks', async () => {
    const editor = await mountEditor();
    const nodeNames = Object.keys(editor.schema.nodes).sort();
    expect(nodeNames).toEqual([
      'callout',
      'codeBlock',
      'divider',
      'doc',
      'hardBreak',
      'image',
      'inkWord',
      'paragraph',
      'sketch',
      'text',
      'todoItem',
      'toggle',
    ]);
    expect(editor.schema.nodes.sketch).toBeDefined();
  });

  it('BL-02, BL-03, BL-04: embeds CodeMirror 6, detects VS Code clipboard mode, copies, switches language, and collapses >25 lines', async () => {
    const editor = await mountEditor();

    const longSnippet = Array.from(
      { length: 30 },
      (_, idx) => `int line_${idx + 1} = ${idx + 1};`,
    ).join('\n');

    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: writeTextMock,
        read: async () => [
          {
            types: ['text/plain', 'vscode-editor-data'],
            getType: async (mime: string) =>
              new Blob(
                [
                  mime === 'vscode-editor-data'
                    ? JSON.stringify({ mode: 'cpp' })
                    : longSnippet,
                ],
                { type: 'text/plain' },
              ),
          },
        ],
        readText: async () => longSnippet,
      },
    });

    await act(async () => {
      await pasteCodeIntoEditor(editor);
    });

    await waitFor(() => {
      expect(screen.getByTestId('code-block-node')).toBeTruthy();
      expect(screen.getByTestId('codeblock-collapse-bar')).toBeTruthy();
    });

    const codeBlockEl = screen.getByTestId('code-block-node');
    expect(codeBlockEl.getAttribute('data-language')).toBe('cpp');
    expect(codeBlockEl.getAttribute('data-collapsed')).toBe('true');
    expect(
      codeBlockEl.querySelector('.cm-editor .cm-lineNumbers'),
    ).toBeTruthy();

    const collapseBtn = screen.getByTestId('codeblock-collapse-btn');
    expect(collapseBtn.textContent).toBe('Show all (30 lines)');

    await act(async () => {
      fireEvent.click(collapseBtn);
    });
    await waitFor(() => {
      expect(codeBlockEl.getAttribute('data-collapsed')).toBe('false');
      expect(collapseBtn.textContent).toBe('Collapse');
    });
    expect(editor.state.doc.textContent).toContain('line_30');

    const langSelect = screen.getByTestId(
      'codeblock-lang-select',
    ) as HTMLSelectElement;
    await act(async () => {
      fireEvent.change(langSelect, { target: { value: 'go' } });
    });
    await waitFor(() => {
      expect(codeBlockEl.getAttribute('data-language')).toBe('go');
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('codeblock-copy-btn'));
    });
    expect(writeTextMock).toHaveBeenCalledWith(longSnippet);

    await act(async () => {
      insertCodeBlockWithText(editor, 'fn main() {}', 'rust');
    });
    await waitFor(() => {
      expect(screen.getAllByTestId('code-block-node')).toHaveLength(2);
    });
    expect(screen.getAllByTestId('codeblock-collapse-bar')).toHaveLength(1);
  });

  it('BL-05, BL-06, BL-07: inserts callouts, toggles, dividers, moves/deletes blocks, and supports Ctrl+Z undo', async () => {
    const editor = await mountEditor(createEmptyDocJson('First paragraph'));

    await act(async () => {
      editor.commands.setTextSelection(4);
      insertCallout(editor, 'complexity');
    });
    await waitFor(() => {
      expect(screen.getByTestId('callout-block')).toBeTruthy();
    });
    expect(
      screen.getByTestId('callout-block').getAttribute('data-callout-kind'),
    ).toBe('complexity');
    expect(screen.getByTestId('callout-kind-label').textContent).toBe(
      'Complexity',
    );

    await act(async () => {
      fireEvent.change(screen.getByTestId('callout-kind-select'), {
        target: { value: 'mistake' },
      });
    });
    await waitFor(() => {
      expect(
        screen.getByTestId('callout-block').getAttribute('data-callout-kind'),
      ).toBe('mistake');
    });

    await act(async () => {
      insertToggle(editor, 'Dry run cases');
    });
    await waitFor(() => {
      expect(screen.getByTestId('toggle-block')).toBeTruthy();
    });
    const toggleContent = screen.getByTestId('toggle-content');
    expect(toggleContent.hasAttribute('hidden')).toBe(false);

    await act(async () => {
      fireEvent.click(screen.getByTestId('toggle-chevron-btn'));
    });
    await waitFor(() => {
      expect(toggleContent.hasAttribute('hidden')).toBe(true);
      expect(screen.getByTestId('toggle-block').getAttribute('data-open')).toBe(
        'false',
      );
    });

    await act(async () => {
      fireEvent.change(screen.getByTestId('toggle-summary-input'), {
        target: { value: 'Edge cases trace' },
      });
    });
    await waitFor(() => {
      expect(
        (screen.getByTestId('toggle-summary-input') as HTMLInputElement).value,
      ).toBe('Edge cases trace');
    });

    await act(async () => {
      insertDivider(editor);
    });
    await waitFor(() => {
      expect(screen.getByTestId('divider-block')).toBeTruthy();
    });

    const beforeMoveTypes = Array.from(
      { length: editor.state.doc.childCount },
      (_, idx) => editor.state.doc.child(idx).type.name,
    );
    expect(beforeMoveTypes).toEqual([
      'paragraph',
      'callout',
      'toggle',
      'divider',
      'paragraph',
    ]);

    act(() => {
      const togglePos =
        editor.state.doc.child(0).nodeSize + editor.state.doc.child(1).nodeSize;
      editor.commands.setTextSelection(togglePos + 2);
      moveCurrentBlock(editor, 'up');
    });

    const afterMoveTypes = Array.from(
      { length: editor.state.doc.childCount },
      (_, idx) => editor.state.doc.child(idx).type.name,
    );
    expect(afterMoveTypes).toEqual([
      'paragraph',
      'toggle',
      'callout',
      'divider',
      'paragraph',
    ]);

    act(() => {
      deleteCurrentBlock(editor);
    });
    expect(editor.state.doc.childCount).toBe(4);

    act(() => {
      editor.commands.undo();
    });
    expect(editor.state.doc.childCount).toBe(5);

    act(() => {
      editor.commands.undo();
    });
    expect(
      Array.from(
        { length: editor.state.doc.childCount },
        (_, idx) => editor.state.doc.child(idx).type.name,
      ),
    ).toEqual(['paragraph', 'callout', 'toggle', 'divider', 'paragraph']);
  });
});
