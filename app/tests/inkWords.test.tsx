import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import {
  insertInkWordsAtCaret,
  joinSelectedInkWords,
  splitInkWordAtSelection,
} from '../src/editor/extensions/BlockActions';
import {
  createMemoryIpcAdapter,
  getPage,
  getSettings,
  resetMemoryIpcAdapter,
  setIpcAdapter,
} from '../src/ipc/client';
import type {
  InkWordRecord,
  NormalizedWordPayload,
  SavePagePayload,
} from '../src/ipc/types';
import { useEditorUiStore } from '../src/stores/editorUiStore';
import { useInkStore } from '../src/stores/inkStore';
import { useModeStore } from '../src/stores/modeStore';
import { usePageStore } from '../src/stores/pageStore';
import { useSettingsStore } from '../src/stores/settingsStore';
import { useSizeStore } from '../src/stores/sizeStore';
import { useTreeStore } from '../src/stores/treeStore';
import {
  encodeStrokes,
  outlineFromEncoded,
  resetInkEngine,
} from '../src/strip/inkEngine';
import { createSyntheticPointerEvent } from './helpers/pointerEvents';

async function makeWordPayload(
  strokes: Float32Array[],
  width: number,
  height: number,
  baseline: number,
  strokeWidth = 2.2,
): Promise<NormalizedWordPayload> {
  const bytes = await encodeStrokes(strokes);
  const svgPath = await outlineFromEncoded(bytes, strokeWidth);
  return {
    width,
    height,
    baseline,
    svgPath,
    strokesBytes: bytes,
    rawStrokesBytes: bytes,
  };
}

function measurePathYThickness(svgPath: string): number {
  const tokens = svgPath.trim().split(/\s+/);
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < tokens.length; i += 1) {
    const cmd = tokens[i];
    if (cmd === 'M' || cmd === 'L') {
      const y = Number(tokens[i + 2]);
      if (Number.isFinite(y)) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      i += 2;
    }
  }
  return maxY - minY;
}

describe('InkWordNode, word editing, eraser, lasso, calibration, and NF-03', () => {
  beforeEach(() => {
    resetMemoryIpcAdapter();
    resetInkEngine();
    useEditorUiStore.getState().reset();
    useModeStore.getState().reset();
    useSizeStore.getState().reset();
    useTreeStore.getState().reset();
    usePageStore.getState().reset();
    useInkStore.getState().reset();
    useSettingsStore.getState().reset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    resetMemoryIpcAdapter();
    resetInkEngine();
  });

  async function mountApp(): Promise<Editor> {
    await act(async () => {
      render(createElement(App));
    });
    await waitFor(() => {
      expect(screen.getByTestId('page-body-editor')).toBeTruthy();
      expect(useEditorUiStore.getState().activeEditor).not.toBeNull();
    });
    return useEditorUiStore.getState().activeEditor as Editor;
  }

  it('IW-01, IW-02, IW-03, IW-04: mixes ink words inline with text, aligns baseline, deletes with Ctrl+Backspace, and restores via Ctrl+Z', async () => {
    const editor = await mountApp();

    const wordA = await makeWordPayload(
      [new Float32Array([2, 10, 0, 22, 10, 10])],
      24,
      16,
      13,
    );
    const wordB = await makeWordPayload(
      [new Float32Array([2, 10, 0, 26, 10, 10])],
      28,
      18,
      14,
    );

    let insertedIds: string[] = [];
    await act(async () => {
      editor.commands.setContent({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { id: 'p-mix', level: 1 },
            content: [{ type: 'text', text: 'Typed suffix' }],
          },
        ],
      });
      editor.commands.setTextSelection(1);
      insertedIds = insertInkWordsAtCaret(
        editor,
        [wordA, wordB],
        1,
        0,
        'inline',
      );
    });

    expect(insertedIds).toHaveLength(2);
    const id0 = insertedIds[0] ?? '';
    const id1 = insertedIds[1] ?? '';

    const svg0 = document.querySelector<SVGElement>(
      `svg[data-ink-word-id="${id0}"]`,
    );
    expect(svg0).not.toBeNull();
    expect(svg0?.getAttribute('width')).toBe('24');
    expect(svg0?.getAttribute('height')).toBe('16');
    expect(svg0?.getAttribute('viewBox')).toBe('0 0 24 16');
    expect(svg0?.style.verticalAlign).toBe('baseline');
    expect(svg0?.style.marginBottom).toBe('-3px');

    const firstPara = editor.state.doc.child(0);
    expect(firstPara.textContent).toContain('Typed suffix');
    let inkCount = 0;
    firstPara.forEach((child) => {
      if (child.type.name === 'inkWord') {
        inkCount += 1;
      }
    });
    expect(inkCount).toBe(2);

    await act(async () => {
      await usePageStore.getState().flushSave();
    });

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Backspace',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(document.querySelector(`svg[data-ink-word-id="${id1}"]`)).toBeNull();
    expect(
      document.querySelector(`svg[data-ink-word-id="${id0}"]`),
    ).not.toBeNull();

    expect(useInkStore.getState().words.has(id1)).toBe(true);

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'z',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      await Promise.resolve();
    });
    expect(
      document.querySelector(`svg[data-ink-word-id="${id1}"]`),
    ).not.toBeNull();

    act(() => {
      editor.commands.setTextSelection(
        editor.state.doc.child(0).content.size + 1,
      );
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Backspace',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(editor.state.doc.textContent).not.toContain('suffix');
  });

  it('IW-05: Ctrl+J joins selected adjacent ink words and Space splits an ink word with Ctrl+Z undo', async () => {
    const editor = await mountApp();

    const w1 = await makeWordPayload(
      [new Float32Array([2, 8, 0, 18, 12, 10])],
      20,
      16,
      14,
    );
    const w2 = await makeWordPayload(
      [new Float32Array([2, 8, 0, 22, 12, 10])],
      24,
      16,
      14,
    );

    await act(async () => {
      editor.commands.setTextSelection(1);
      insertInkWordsAtCaret(editor, [w1, w2], 1, 0, 'inline');
    });

    expect(document.querySelectorAll('[data-ink-word-id]')).toHaveLength(2);

    await act(async () => {
      const para = editor.state.doc.child(0);
      editor.view.dispatch(
        editor.state.tr.setSelection(
          TextSelection.create(editor.state.doc, 1, 1 + para.content.size),
        ),
      );
      await joinSelectedInkWords(editor);
    });

    const afterJoinSvgs = document.querySelectorAll('[data-ink-word-id]');
    expect(afterJoinSvgs).toHaveLength(1);
    const joinedId = afterJoinSvgs[0]?.getAttribute('data-ink-word-id') ?? '';
    expect(joinedId.length).toBeGreaterThan(0);

    await act(async () => {
      await splitInkWordAtSelection(editor);
    });
    expect(document.querySelectorAll('[data-ink-word-id]')).toHaveLength(2);

    await act(async () => {
      editor.commands.undo();
      await Promise.resolve();
    });
    expect(document.querySelectorAll('[data-ink-word-id]')).toHaveLength(1);

    await act(async () => {
      editor.commands.undo();
      await Promise.resolve();
    });
    expect(document.querySelectorAll('[data-ink-word-id]')).toHaveLength(2);

    const splittable = await makeWordPayload(
      [
        new Float32Array([2, 8, 0, 10, 12, 5]),
        new Float32Array([26, 8, 10, 36, 12, 15]),
      ],
      40,
      16,
      14,
    );

    let splitIds: string[] = [];
    await act(async () => {
      editor.commands.setContent({
        type: 'doc',
        content: [{ type: 'paragraph', attrs: { id: 'p-split', level: 1 } }],
      });
      editor.commands.setTextSelection(1);
      splitIds = insertInkWordsAtCaret(editor, [splittable], 1, 0, 'inline');
    });

    const targetPos = 1;
    expect(splitIds).toHaveLength(1);
    act(() => {
      editor.view.dispatch(
        editor.state.tr.setSelection(
          NodeSelection.create(editor.state.doc, targetPos),
        ),
      );
    });

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: ' ',
          code: 'Space',
          bubbles: true,
          cancelable: true,
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(document.querySelectorAll('[data-ink-word-id]')).toHaveLength(2);
  });

  it('IW-06, SZ-02, WS-07: Alt+1..3 recolors selected ink words and Ctrl+1..4 resizes geometry without scaling stroke width', async () => {
    const editor = await mountApp();

    const bar = await makeWordPayload(
      [new Float32Array([2, 10, 0, 26, 10, 10])],
      28,
      20,
      16,
      2.2,
    );

    let ids: string[] = [];
    await act(async () => {
      editor.commands.setTextSelection(1);
      ids = insertInkWordsAtCaret(editor, [bar], 1, 0, 'inline');
    });

    const id = ids[0] ?? '';
    const initialPath = useInkStore.getState().words.get(id)?.svgPath ?? '';
    expect(measurePathYThickness(initialPath)).toBeCloseTo(2.2, 1);

    act(() => {
      editor.view.dispatch(
        editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 1)),
      );
    });

    const selectedSvg = document.querySelector<SVGElement>(
      `svg[data-ink-word-id="${id}"]`,
    );
    expect(selectedSvg?.style.backgroundColor).toBe('var(--selection)');

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: '3',
          altKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      await Promise.resolve();
    });
    expect(useSizeStore.getState().color).toBe(3);
    expect(
      document
        .querySelector(`svg[data-ink-word-id="${id}"]`)
        ?.getAttribute('data-ink-color'),
    ).toBe('3');
    expect(
      document
        .querySelector(`svg[data-ink-word-id="${id}"] path`)
        ?.getAttribute('fill'),
    ).toBe('var(--ink-highlight)');

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: '4',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      await Promise.resolve();
    });

    const headingSvg = document.querySelector(`svg[data-ink-word-id="${id}"]`);
    expect(headingSvg?.getAttribute('data-ink-level')).toBe('3');
    const newW = Number(headingSvg?.getAttribute('width'));
    expect(newW).toBeCloseTo(28 * (1.15 / 0.45), 1);

    const resizedPath = useInkStore.getState().words.get(id)?.svgPath ?? '';
    expect(measurePathYThickness(resizedPath)).toBeCloseTo(3.4, 1);

    await act(async () => {
      editor.commands.undo();
      await Promise.resolve();
    });
    const undoneSvg = document.querySelector(`svg[data-ink-word-id="${id}"]`);
    expect(undoneSvg?.getAttribute('data-ink-level')).toBe('1');
    expect(Number(undoneSvg?.getAttribute('width'))).toBeCloseTo(28, 1);
  });

  it('ER-01, ER-02, IN-04: page eraser deletes touched ink words and pen lasso selects overlapping ink words', async () => {
    const editor = await mountApp();

    const w1 = await makeWordPayload(
      [new Float32Array([2, 8, 0, 18, 8, 10])],
      24,
      18,
      14,
    );
    const w2 = await makeWordPayload(
      [new Float32Array([2, 8, 0, 18, 8, 10])],
      24,
      18,
      14,
    );

    let ids: string[] = [];
    await act(async () => {
      editor.commands.setTextSelection(1);
      ids = insertInkWordsAtCaret(editor, [w1, w2], 1, 0, 'inline');
    });

    const id1 = ids[0] ?? '';
    const id2 = ids[1] ?? '';

    const el1 = document.querySelector(
      `svg[data-ink-word-id="${id1}"]`,
    ) as SVGElement;
    const el2 = document.querySelector(
      `svg[data-ink-word-id="${id2}"]`,
    ) as SVGElement;

    vi.spyOn(el1, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 100,
      right: 124,
      bottom: 118,
      width: 24,
      height: 18,
      x: 100,
      y: 100,
      toJSON: () => ({}),
    });
    vi.spyOn(el2, 'getBoundingClientRect').mockReturnValue({
      left: 140,
      top: 100,
      right: 164,
      bottom: 118,
      width: 24,
      height: 18,
      x: 140,
      y: 100,
      toJSON: () => ({}),
    });

    const viewport = screen.getByTestId('register-scroll-viewport');

    act(() => {
      viewport.dispatchEvent(
        createSyntheticPointerEvent('pointerdown', {
          pointerType: 'pen',
          buttons: 2,
          clientX: 90,
          clientY: 90,
        }),
      );
      viewport.dispatchEvent(
        createSyntheticPointerEvent('pointermove', {
          pointerType: 'pen',
          buttons: 2,
          clientX: 175,
          clientY: 90,
        }),
      );
      viewport.dispatchEvent(
        createSyntheticPointerEvent('pointermove', {
          pointerType: 'pen',
          buttons: 2,
          clientX: 175,
          clientY: 130,
        }),
      );
      viewport.dispatchEvent(
        createSyntheticPointerEvent('pointermove', {
          pointerType: 'pen',
          buttons: 2,
          clientX: 90,
          clientY: 130,
        }),
      );
      viewport.dispatchEvent(
        createSyntheticPointerEvent('pointerup', {
          pointerType: 'pen',
          buttons: 0,
          clientX: 90,
          clientY: 130,
        }),
      );
    });

    expect(el1.getAttribute('data-selected')).toBe('true');
    expect(el2.getAttribute('data-selected')).toBe('true');

    act(() => {
      viewport.dispatchEvent(
        createSyntheticPointerEvent('pointerdown', {
          pointerType: 'pen',
          buttons: 1,
          altKey: true,
          clientX: 112,
          clientY: 109,
        }),
      );
      viewport.dispatchEvent(
        createSyntheticPointerEvent('pointerup', {
          pointerType: 'pen',
          buttons: 0,
          altKey: true,
          clientX: 112,
          clientY: 109,
        }),
      );
    });

    expect(document.querySelector(`svg[data-ink-word-id="${id1}"]`)).toBeNull();
    expect(
      document.querySelector(`svg[data-ink-word-id="${id2}"]`),
    ).not.toBeNull();

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'e',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(useModeStore.getState().mode).toBe('erase');

    act(() => {
      viewport.dispatchEvent(
        createSyntheticPointerEvent('pointerdown', {
          pointerType: 'pen',
          buttons: 1,
          clientX: 150,
          clientY: 109,
        }),
      );
      viewport.dispatchEvent(
        createSyntheticPointerEvent('pointerup', {
          pointerType: 'pen',
          buttons: 0,
          clientX: 150,
          clientY: 109,
        }),
      );
    });

    expect(document.querySelector(`svg[data-ink-word-id="${id2}"]`)).toBeNull();
  });

  it('WS-09: calibrates handwriting over 3 sample lines and persists to SQLite settings', async () => {
    await mountApp();

    expect(screen.getByTestId('calibration-banner')).toBeTruthy();

    act(() => {
      fireEvent.click(screen.getByTestId('open-calibration-btn'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('calibration-modal')).toBeTruthy();
    });

    for (let step = 0; step < 3; step += 1) {
      const calibCanvas = screen.getByTestId('calibration-canvas');
      act(() => {
        calibCanvas.dispatchEvent(
          createSyntheticPointerEvent('pointerdown', {
            pointerType: 'pen',
            buttons: 1,
            clientX: 40,
            clientY: 90,
          }),
        );
        calibCanvas.dispatchEvent(
          createSyntheticPointerEvent('pointermove', {
            pointerType: 'pen',
            buttons: 1,
            clientX: 70,
            clientY: 120,
          }),
        );
        calibCanvas.dispatchEvent(
          createSyntheticPointerEvent('pointerup', {
            pointerType: 'pen',
            buttons: 0,
            clientX: 70,
            clientY: 120,
          }),
        );
      });

      await act(async () => {
        fireEvent.click(screen.getByTestId('calibration-save-line-btn'));
      });
    }

    await waitFor(() => {
      expect(screen.queryByTestId('calibration-modal')).toBeNull();
    });

    expect(useSettingsStore.getState().calibration.samples).toBe(3);
    const savedSettings = await getSettings();
    expect(savedSettings.calibration).toBeDefined();
    const parsed = JSON.parse(savedSettings.calibration ?? '{}') as {
      samples?: number;
    };
    expect(parsed.samples).toBe(3);
  });

  it('persists inkUpserts and inkDeletes in one SaveQueue transaction and restores on reopen', async () => {
    const base = createMemoryIpcAdapter();
    const savePayloads: SavePagePayload[] = [];
    setIpcAdapter({
      ...base,
      savePage: async (payload) => {
        savePayloads.push(payload);
        return base.savePage(payload);
      },
    });

    const editor = await mountApp();
    const pageId = usePageStore.getState().activePage?.id ?? '';

    const w1 = await makeWordPayload(
      [new Float32Array([2, 8, 0, 18, 10, 10])],
      24,
      16,
      13,
    );

    let ids: string[] = [];
    await act(async () => {
      editor.commands.setTextSelection(1);
      ids = insertInkWordsAtCaret(editor, [w1], 1, 1, 'inline');
    });

    await act(async () => {
      await usePageStore.getState().flushSave();
    });

    const lastSave = savePayloads.at(-1);
    expect(lastSave?.inkUpserts.map((w) => w.id)).toEqual(ids);
    expect(lastSave?.inkDeletes).toEqual([]);

    await act(async () => {
      await usePageStore.getState().openPage(null);
      await usePageStore.getState().openPage(pageId);
    });

    const persisted = await getPage(pageId);
    expect(persisted.inkWords).toHaveLength(1);
    const restoredId = ids[0] ?? '';
    expect(useInkStore.getState().words.get(restoredId)?.svgPath).toBeTruthy();
  });

  it('NF-03: opens a page with 500 synthetic ink words in <= 100 ms', async () => {
    const base = createMemoryIpcAdapter();
    const tree = await base.listTree();
    const targetPageId = tree.notebooks[0]?.sections[0]?.pages[0]?.id ?? '';
    const sampleBytes = await encodeStrokes([
      new Float32Array([2, 6, 0, 10, 12, 4, 20, 6, 8, 28, 12, 12]),
    ]);

    const fiveHundredWords: InkWordRecord[] = [];
    const docContent: Array<{
      type: string;
      attrs: Record<string, unknown>;
    }> = [];

    for (let i = 0; i < 500; i += 1) {
      const id = `word-${String(i).padStart(3, '0')}`;
      fiveHundredWords.push({
        id,
        pageId: targetPageId,
        sizeLevel: 1,
        color: 0,
        width: 32,
        height: 18,
        baseline: 14,
        strokes: sampleBytes,
        rawStrokes: sampleBytes,
        recognizedText: null,
      });
      docContent.push({
        type: 'inkWord',
        attrs: { id, level: 1, color: 0, w: 32, h: 18, baseline: 14 },
      });
    }

    const bigDocJson = JSON.stringify({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { id: 'p-500', level: 1 },
          content: docContent,
        },
      ],
    });

    setIpcAdapter({
      ...base,
      getPage: async (id) => {
        const page = await base.getPage(id);
        return {
          ...page,
          docJson: bigDocJson,
          inkWords: fiveHundredWords,
        };
      },
    });

    await act(async () => {
      await usePageStore.getState().openPage(targetPageId);
    });

    const elapsedMs = usePageStore.getState().lastPageOpenMs ?? 9999;
    expect(useInkStore.getState().words.size).toBe(500);
    expect(elapsedMs).toBeLessThanOrEqual(100);
    expect(
      useInkStore.getState().words.get('word-499')?.svgPath.length ?? 0,
    ).toBeGreaterThan(0);
  });
});
