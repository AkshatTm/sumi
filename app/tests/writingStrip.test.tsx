import { act, render, screen, waitFor } from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { getDraft, resetMemoryIpcAdapter, saveDraft } from '../src/ipc/client';
import { perfTracker } from '../src/perf/perfTracker';
import { useEditorUiStore } from '../src/stores/editorUiStore';
import { useInkStore } from '../src/stores/inkStore';
import { useModeStore } from '../src/stores/modeStore';
import { usePageStore } from '../src/stores/pageStore';
import { useSettingsStore } from '../src/stores/settingsStore';
import { useSizeStore } from '../src/stores/sizeStore';
import { useTreeStore } from '../src/stores/treeStore';
import {
  encodeStrokes,
  getInkEngineTiming,
  resetInkEngine,
  warmupInkEngine,
} from '../src/strip/inkEngine';
import { createSyntheticPointerEvent } from './helpers/pointerEvents';

function mockStripRect(width = 640, height = 220): void {
  const strip = screen.getByTestId('writing-strip');
  vi.spyOn(strip, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
}

function drawStrokeOnStrip(
  canvas: HTMLElement,
  points: ReadonlyArray<readonly [number, number]>,
): void {
  const first = points[0];
  if (!first) {
    return;
  }
  canvas.dispatchEvent(
    createSyntheticPointerEvent('pointerdown', {
      pointerType: 'pen',
      buttons: 1,
      pressure: 0.6,
      clientX: first[0],
      clientY: first[1],
    }),
  );
  for (let i = 1; i < points.length; i += 1) {
    const pt = points[i];
    if (!pt) {
      continue;
    }
    canvas.dispatchEvent(
      createSyntheticPointerEvent('pointermove', {
        pointerType: 'pen',
        buttons: 1,
        pressure: 0.6,
        clientX: pt[0],
        clientY: pt[1],
      }),
    );
  }
  const last = points[points.length - 1] ?? first;
  canvas.dispatchEvent(
    createSyntheticPointerEvent('pointerup', {
      pointerType: 'pen',
      buttons: 0,
      pressure: 0,
      clientX: last[0],
      clientY: last[1],
    }),
  );
}

describe('WritingStrip and normalization flow (WS-01..WS-05, WS-08, WS-10, IN-06, IN-07, NF-02)', () => {
  beforeEach(async () => {
    resetMemoryIpcAdapter();
    resetInkEngine();
    await warmupInkEngine();
    perfTracker.reset();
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

  async function renderWorkspaceApp(): Promise<Editor> {
    await act(async () => {
      render(createElement(App));
    });
    await waitFor(() => {
      expect(screen.getByTestId('writing-strip')).toBeTruthy();
      expect(useEditorUiStore.getState().activeEditor).not.toBeNull();
    });
    mockStripRect(640, 220);
    return useEditorUiStore.getState().activeEditor as Editor;
  }

  it('WS-01, IN-06, IN-07: renders strip guides, dynamic size badge, imperative hover dot, and mouse-in-strip warning', async () => {
    await renderWorkspaceApp();

    const strip = screen.getByTestId('writing-strip');
    expect(strip.getAttribute('data-writing-strip')).toBe('true');
    expect(screen.getByTestId('strip-baseline-guide')).toBeTruthy();

    const xGuide = screen.getByTestId('strip-xheight-guide');
    const bodyHeight = Number(xGuide.getAttribute('data-guide-height'));
    expect(screen.getByTestId('strip-mode-badge').textContent).toBe(
      'Body · Write',
    );

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: '4',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(screen.getByTestId('strip-mode-badge').textContent).toBe(
      'Heading · Write',
    );
    const headingHeight = Number(
      screen
        .getByTestId('strip-xheight-guide')
        .getAttribute('data-guide-height'),
    );
    expect(headingHeight).toBeGreaterThan(bodyHeight);

    const canvas = screen.getByTestId('writing-strip-canvas');
    const hoverDot = screen.getByTestId('strip-hover-dot');
    const modeListener = vi.fn();
    const sizeListener = vi.fn();
    const unsubMode = useModeStore.subscribe(modeListener);
    const unsubSize = useSizeStore.subscribe(sizeListener);

    act(() => {
      canvas.dispatchEvent(
        createSyntheticPointerEvent('pointermove', {
          pointerType: 'pen',
          buttons: 0,
          clientX: 140,
          clientY: 110,
        }),
      );
    });
    expect(hoverDot.style.opacity).toBe('0.6');
    expect(hoverDot.style.transform).toContain('translate3d(137px, 107px, 0)');
    expect(modeListener).not.toHaveBeenCalled();
    expect(sizeListener).not.toHaveBeenCalled();

    unsubMode();
    unsubSize();

    act(() => {
      canvas.dispatchEvent(
        createSyntheticPointerEvent('pointerdown', {
          pointerType: 'mouse',
          buttons: 1,
          clientX: 60,
          clientY: 80,
        }),
      );
    });
    expect(screen.getByTestId('pen-not-detected-banner')).toBeTruthy();
  });

  it('WS-02: auto-advances strip horizontally past 75% width', async () => {
    await renderWorkspaceApp();

    const strip = screen.getByTestId('writing-strip');
    const canvas = screen.getByTestId('writing-strip-canvas');
    const scrollLayer = screen.getByTestId('strip-scroll-layer');
    expect(strip.getAttribute('data-scroll-offset')).toBe('0');

    act(() => {
      drawStrokeOnStrip(canvas, [
        [450, 120],
        [495, 135],
        [530, 145],
      ]);
    });

    const offset = Number(strip.getAttribute('data-scroll-offset'));
    expect(offset).toBeGreaterThan(0);
    expect(scrollLayer.style.transform).toBe(`translateX(-${offset}px)`);
  });

  it('WS-03, WS-05, NF-02: commits at caret on 900 ms pause, Enter paragraph, Shift+Enter line break within <= 30 ms', async () => {
    const editor = await renderWorkspaceApp();
    const canvas = screen.getByTestId('writing-strip-canvas');

    act(() => {
      editor.commands.setContent({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { id: 'p-caret', level: 1 },
            content: [{ type: 'text', text: 'Alpha Omega' }],
          },
        ],
      });
      editor.commands.setTextSelection(7);
    });

    vi.useFakeTimers();

    act(() => {
      drawStrokeOnStrip(canvas, [
        [40, 120],
        [45, 145],
        [60, 145],
        [65, 120],
      ]);
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(899);
    });
    expect(editor.state.doc.textContent).toBe('Alpha Omega');
    expect(document.querySelectorAll('[data-ink-word-id]')).toHaveLength(0);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const wordsAfterPause = document.querySelectorAll('[data-ink-word-id]');
    expect(wordsAfterPause.length).toBeGreaterThanOrEqual(1);
    expect(getInkEngineTiming().lastNormalizeMs).toBeLessThanOrEqual(30);
    expect(perfTracker.getSnapshot().commitP95Ms).toBeLessThanOrEqual(30);

    const firstParagraphText = editor.state.doc
      .child(0)
      .textBetween(0, editor.state.doc.child(0).content.size, '', ' ');
    expect(firstParagraphText.startsWith('Alpha')).toBe(true);
    expect(firstParagraphText.endsWith('Omega')).toBe(true);

    act(() => {
      drawStrokeOnStrip(canvas, [
        [80, 120],
        [95, 148],
      ]);
    });

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          cancelable: true,
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(editor.state.doc.childCount).toBe(2);
    expect(
      document.querySelectorAll('[data-ink-word-id]').length,
    ).toBeGreaterThanOrEqual(2);

    act(() => {
      drawStrokeOnStrip(canvas, [
        [100, 120],
        [115, 148],
      ]);
    });

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    let hasHardBreak = false;
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'hardBreak') {
        hasHardBreak = true;
      }
    });
    expect(hasHardBreak).toBe(true);
  });

  it('WS-04: Space forces a word break and Esc clears strip and draft', async () => {
    const editor = await renderWorkspaceApp();
    const pageId = usePageStore.getState().activePage?.id ?? '';
    const canvas = screen.getByTestId('writing-strip-canvas');
    const strip = screen.getByTestId('writing-strip');

    act(() => {
      editor.commands.setTextSelection(1);
    });

    act(() => {
      drawStrokeOnStrip(canvas, [
        [30, 120],
        [45, 148],
      ]);
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: ' ',
          code: 'Space',
          bubbles: true,
          cancelable: true,
        }),
      );
      drawStrokeOnStrip(canvas, [
        [46, 120],
        [60, 148],
      ]);
    });

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          cancelable: true,
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(document.querySelectorAll('[data-ink-word-id]')).toHaveLength(2);

    act(() => {
      drawStrokeOnStrip(canvas, [
        [80, 120],
        [100, 148],
      ]);
    });
    expect(strip.getAttribute('data-has-strokes')).toBe('true');

    await waitFor(
      async () => {
        const savedDraft = await getDraft(pageId);
        expect(savedDraft).not.toBeNull();
      },
      { timeout: 1000 },
    );

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        }),
      );
      await Promise.resolve();
    });

    expect(strip.getAttribute('data-has-strokes')).toBe('false');
    expect(await getDraft(pageId)).toBeNull();
  });

  it('WS-08: scratch-out zig-zag deletes committed ink words instead of inserting ink', async () => {
    const editor = await renderWorkspaceApp();
    const canvas = screen.getByTestId('writing-strip-canvas');

    vi.useFakeTimers();

    act(() => {
      editor.commands.setTextSelection(1);
      drawStrokeOnStrip(canvas, [
        [40, 120],
        [60, 148],
        [80, 120],
      ]);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(910);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(document.querySelectorAll('[data-ink-word-id]')).toHaveLength(1);

    act(() => {
      drawStrokeOnStrip(canvas, [
        [20, 130],
        [120, 132],
        [25, 135],
        [118, 137],
        [28, 140],
        [122, 142],
        [30, 145],
      ]);
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(910);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(document.querySelectorAll('[data-ink-word-id]')).toHaveLength(0);

    await act(async () => {
      editor.commands.undo();
      await Promise.resolve();
    });
    expect(document.querySelectorAll('[data-ink-word-id]')).toHaveLength(1);
  });

  it('WS-10: saves uncommitted draft every 200 ms and restores strokes when reopening page', async () => {
    await renderWorkspaceApp();
    const pageId = usePageStore.getState().activePage?.id ?? '';
    const canvas = screen.getByTestId('writing-strip-canvas');
    const strip = screen.getByTestId('writing-strip');

    act(() => {
      drawStrokeOnStrip(canvas, [
        [50, 115],
        [75, 145],
      ]);
    });

    await waitFor(
      async () => {
        const draft = await getDraft(pageId);
        expect(draft).not.toBeNull();
        expect((draft ?? []).length).toBeGreaterThan(0);
      },
      { timeout: 1000 },
    );

    const manualBytes = await encodeStrokes([
      new Float32Array([60, 120, 0, 90, 145, 10]),
    ]);
    await saveDraft(pageId, manualBytes);

    await act(async () => {
      await usePageStore.getState().openPage(null);
      await usePageStore.getState().openPage(pageId);
    });

    await waitFor(() => {
      expect(
        screen.getByTestId('writing-strip').getAttribute('data-has-strokes'),
      ).toBe('true');
    });
    expect(strip).toBeTruthy();
  });
});
