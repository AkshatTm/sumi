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
import {
  createMemoryIpcAdapter,
  getPage,
  resetMemoryIpcAdapter,
  setIpcAdapter,
} from '../src/ipc/client';
import type { SavePagePayload } from '../src/ipc/types';
import { useEditorUiStore } from '../src/stores/editorUiStore';
import { useInkStore } from '../src/stores/inkStore';
import { useModeStore } from '../src/stores/modeStore';
import { usePageStore } from '../src/stores/pageStore';
import { useSettingsStore } from '../src/stores/settingsStore';
import { useSizeStore } from '../src/stores/sizeStore';
import { useTreeStore } from '../src/stores/treeStore';
import {
  decodeSketchStrokes,
  detectShape,
  encodeSketchStrokes,
  resetInkEngine,
  type SketchStrokeData,
  warmupInkEngine,
} from '../src/strip/inkEngine';
import { createSyntheticPointerEvent } from './helpers/pointerEvents';

function makeRectMock(
  left: number,
  top: number,
  width: number,
  height: number,
): DOMRect {
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function drawPenPath(
  target: EventTarget,
  points: ReadonlyArray<readonly [number, number]>,
  options: {
    buttons?: number;
    altKey?: boolean;
    shiftKey?: boolean;
    release?: boolean;
  } = {},
): void {
  const first = points[0];
  if (!first) {
    return;
  }
  const buttons = options.buttons ?? 1;
  target.dispatchEvent(
    createSyntheticPointerEvent('pointerdown', {
      pointerType: 'pen',
      buttons,
      pressure: 0.6,
      altKey: options.altKey ?? false,
      shiftKey: options.shiftKey ?? false,
      clientX: first[0],
      clientY: first[1],
    }),
  );
  for (let i = 1; i < points.length; i += 1) {
    const pt = points[i];
    if (!pt) {
      continue;
    }
    target.dispatchEvent(
      createSyntheticPointerEvent('pointermove', {
        pointerType: 'pen',
        buttons,
        pressure: 0.6,
        altKey: options.altKey ?? false,
        shiftKey: options.shiftKey ?? false,
        clientX: pt[0],
        clientY: pt[1],
      }),
    );
  }
  if (options.release !== false) {
    const last = points[points.length - 1] ?? first;
    target.dispatchEvent(
      createSyntheticPointerEvent('pointerup', {
        pointerType: 'pen',
        buttons: 0,
        pressure: 0,
        altKey: options.altKey ?? false,
        shiftKey: options.shiftKey ?? false,
        clientX: last[0],
        clientY: last[1],
      }),
    );
  }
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

describe('Free-draw mode, sketches, anchoring, shape assist, lasso, eraser, and P4 gate', () => {
  beforeEach(async () => {
    resetMemoryIpcAdapter();
    resetInkEngine();
    await warmupInkEngine();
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

  async function mountWorkspaceApp(): Promise<Editor> {
    await act(async () => {
      render(createElement(App));
    });
    await waitFor(() => {
      expect(screen.getByTestId('page-body-editor')).toBeTruthy();
      expect(useEditorUiStore.getState().activeEditor).not.toBeNull();
    });
    return useEditorUiStore.getState().activeEditor as Editor;
  }

  it('detectShape and sketch codec handle Line, Arrow, Rect, Ellipse, and fixed-width round-trip', async () => {
    const linePts = new Float32Array([10, 20, 0, 60, 20, 10, 120, 20, 20]);
    expect(await detectShape(linePts, 200)).toBeNull();
    const line = await detectShape(linePts, 450);
    expect(line?.kind).toBe('Line');

    const arrowPts = new Float32Array([
      10, 60, 0, 110, 60, 10, 95, 48, 20, 110, 60, 30, 95, 72, 40,
    ]);
    const arrow = await detectShape(arrowPts, 420);
    expect(arrow?.kind).toBe('Arrow');

    const rectPts = new Float32Array([
      20, 20, 0, 140, 20, 10, 140, 90, 20, 20, 90, 30, 20, 20, 40,
    ]);
    const rect = await detectShape(rectPts, 420);
    expect(rect?.kind).toBe('Rect');

    const circleRaw: number[] = [];
    for (let i = 0; i <= 32; i += 1) {
      const a = (i / 32) * Math.PI * 2;
      circleRaw.push(100 + Math.cos(a) * 40, 100 + Math.sin(a) * 40, i * 5);
    }
    const ellipse = await detectShape(new Float32Array(circleRaw), 420);
    expect(ellipse?.kind).toBe('Ellipse');

    const sampleStroke: SketchStrokeData = {
      id: 'stroke-1',
      color: 1,
      width: 2.2,
      points: [10, 20, 0, 80, 20, 10],
      svgPath: '',
    };
    const encoded = encodeSketchStrokes([sampleStroke]);
    const decoded = await decodeSketchStrokes(encoded);
    expect(decoded).toHaveLength(1);
    expect(decoded[0]?.id).toBe('stroke-1');
    expect(decoded[0]?.color).toBe(1);
    expect(decoded[0]?.width).toBe(2.2);
    expect(decoded[0]?.points).toEqual([10, 20, 0, 80, 20, 10]);
    expect(decoded[0]?.svgPath.startsWith('M ')).toBe(true);
    expect(measurePathYThickness(decoded[0]?.svgPath ?? '')).toBeCloseTo(
      2.2,
      1,
    );
  });

  it('FD-01, IN-01, IN-03: Ctrl+T toggles FreeDrawOverlay, pen hover uses amber dot without React updates, lower button pans, Esc exits', async () => {
    await mountWorkspaceApp();

    expect(screen.getByTestId('writing-strip')).toBeTruthy();
    expect(screen.queryByTestId('freedraw-overlay')).toBeNull();

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 't',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    expect(useModeStore.getState().mode).toBe('draw');
    expect(screen.queryByTestId('writing-strip')).toBeNull();
    const overlay = screen.getByTestId('freedraw-overlay');
    const badge = screen.getByTestId('freedraw-badge');
    expect(badge.textContent).toBe('Free-draw');
    expect(badge.style.color).toBe('var(--mode-draw)');

    const modeListener = vi.fn();
    const inkListener = vi.fn();
    const unsubMode = useModeStore.subscribe(modeListener);
    const unsubInk = useInkStore.subscribe(inkListener);

    const hoverDot = screen.getByTestId('freedraw-hover-dot');
    act(() => {
      overlay.dispatchEvent(
        createSyntheticPointerEvent('pointermove', {
          pointerType: 'pen',
          buttons: 0,
          clientX: 160,
          clientY: 220,
        }),
      );
    });

    expect(hoverDot.style.opacity).toBe('0.6');
    expect(hoverDot.style.backgroundColor).toBe('var(--mode-draw)');
    expect(hoverDot.style.transform).toContain('translate3d(157px, 217px, 0)');
    expect(modeListener).not.toHaveBeenCalled();
    expect(inkListener).not.toHaveBeenCalled();

    unsubMode();
    unsubInk();

    const exitBtn = screen.getByTestId('freedraw-exit-btn');
    const exitClick = vi.fn();
    exitBtn.addEventListener('click', exitClick);
    const penOnExit = createSyntheticPointerEvent('pointerdown', {
      pointerType: 'pen',
      buttons: 1,
      clientX: 10,
      clientY: 10,
    });
    exitBtn.dispatchEvent(penOnExit);
    expect(penOnExit.defaultPrevented).toBe(true);
    expect(exitClick).not.toHaveBeenCalled();
    expect(useModeStore.getState().mode).toBe('draw');

    const viewport = screen.getByTestId('register-scroll-viewport');
    viewport.scrollTop = 40;
    act(() => {
      drawPenPath(
        viewport,
        [
          [200, 300],
          [200, 260],
        ],
        { buttons: 4 },
      );
    });
    expect(viewport.scrollTop).toBe(80);
    expect(useInkStore.getState().sketchEntries.size).toBe(0);

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    expect(useModeStore.getState().mode).toBe('write');
    expect(screen.queryByTestId('freedraw-overlay')).toBeNull();
    expect(screen.getByTestId('writing-strip')).toBeTruthy();
  });

  it('FD-02, FD-03: pen below blocks creates SketchNode that grows in whole ruleSpacing steps, draw-only dashed border, and Ctrl+Z undo/redo', async () => {
    const editor = await mountWorkspaceApp();

    const ruledBody = screen.getByTestId('register-ruled-body');
    const firstParaId = String(editor.state.doc.child(0).attrs.id);
    const firstParaEl = ruledBody.querySelector(
      `[data-block-id="${firstParaId}"]`,
    ) as HTMLElement;
    vi.spyOn(ruledBody, 'getBoundingClientRect').mockReturnValue(
      makeRectMock(56, 100, 672, 400),
    );
    vi.spyOn(firstParaEl, 'getBoundingClientRect').mockReturnValue(
      makeRectMock(56, 100, 672, 28),
    );

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 't',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    const viewport = screen.getByTestId('register-scroll-viewport');

    await act(async () => {
      drawPenPath(viewport, [
        [100, 150],
        [180, 150],
      ]);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.getByTestId('sketch-block')).toBeTruthy();
    });

    const sketchBlock = screen.getByTestId('sketch-block');
    expect(sketchBlock.getAttribute('data-height-lines')).toBe('4');
    expect(sketchBlock.style.border).toBe('1px dashed var(--line)');

    const sketchId = sketchBlock.getAttribute('data-block-id') ?? '';
    expect(sketchId.length).toBeGreaterThan(0);

    vi.spyOn(sketchBlock, 'getBoundingClientRect').mockReturnValue(
      makeRectMock(56, 128, 672, 112),
    );

    await act(async () => {
      drawPenPath(viewport, [
        [120, 200],
        [200, 290],
      ]);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(sketchBlock.getAttribute('data-height-lines')).toBe('7');
    });
    expect(sketchBlock.querySelectorAll('path')).toHaveLength(2);

    const firstPath =
      sketchBlock.querySelectorAll('path')[0]?.getAttribute('d') ?? '';
    expect(measurePathYThickness(firstPath)).toBeCloseTo(2.2, 1);

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 't',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(sketchBlock.style.borderStyle).toBe('none');

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 't',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(sketchBlock.style.border).toBe('1px dashed var(--line)');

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
    expect(sketchBlock.getAttribute('data-height-lines')).toBe('4');
    expect(sketchBlock.querySelectorAll('path')).toHaveLength(1);

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Z',
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      await Promise.resolve();
    });
    expect(sketchBlock.getAttribute('data-height-lines')).toBe('7');
    expect(sketchBlock.querySelectorAll('path')).toHaveLength(2);
  });

  it('FD-04: strokes over codeBlock and paragraph anchor to blocks and move with Alt+ArrowDown / Alt+ArrowUp', async () => {
    const editor = await mountWorkspaceApp();

    await act(async () => {
      editor.commands.setContent({
        type: 'doc',
        content: [
          {
            type: 'codeBlock',
            attrs: { id: 'cb-anchor', language: 'cpp', collapsed: false },
            content: [{ type: 'text', text: 'int a = 1;' }],
          },
          {
            type: 'paragraph',
            attrs: { id: 'p-anchor', level: 1 },
            content: [{ type: 'text', text: 'Partition invariant' }],
          },
        ],
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId('code-block-node')).toBeTruthy();
    });

    const ruledBody = screen.getByTestId('register-ruled-body');
    const codeBlockEl = screen.getByTestId('code-block-node');
    const paraEl = ruledBody.querySelector(
      '[data-block-id="p-anchor"]',
    ) as HTMLElement;

    let paraTop = 190;
    let codeTop = 100;
    const origGetRect = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      function mockRect(this: HTMLElement) {
        const testId = this.getAttribute('data-testid');
        const blockId = this.getAttribute('data-block-id');
        if (testId === 'register-ruled-body') {
          return makeRectMock(56, 100, 672, 200);
        }
        if (blockId === 'cb-anchor') {
          return makeRectMock(56, codeTop, 672, 80);
        }
        if (blockId === 'p-anchor') {
          return makeRectMock(56, paraTop, 672, 28);
        }
        return origGetRect.call(this);
      },
    );
    expect(paraEl).toBeTruthy();

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 't',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    const viewport = screen.getByTestId('register-scroll-viewport');

    await act(async () => {
      drawPenPath(viewport, [
        [90, 120],
        [150, 145],
      ]);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.getByTestId('anchored-sketch-cb-anchor')).toBeTruthy();
    });
    expect(
      codeBlockEl.querySelector('[data-testid="anchored-sketch-cb-anchor"]'),
    ).toBeTruthy();

    await act(async () => {
      drawPenPath(viewport, [
        [90, 200],
        [140, 205],
      ]);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.getByTestId('anchored-sketch-p-anchor')).toBeTruthy();
    });

    const paraOverlayBefore = document.querySelector<HTMLElement>(
      '[data-anchored-overlay-for="p-anchor"]',
    );
    expect(paraOverlayBefore?.getAttribute('data-block-index')).toBe('1');
    expect(paraOverlayBefore?.style.top).toBe('90px');

    paraTop = 100;
    codeTop = 138;

    act(() => {
      editor.commands.setTextSelection(1);
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'ArrowDown',
          altKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    expect(editor.state.doc.child(0).attrs.id).toBe('p-anchor');
    expect(editor.state.doc.child(1).attrs.id).toBe('cb-anchor');

    await waitFor(() => {
      const movedParaOverlay = document.querySelector<HTMLElement>(
        '[data-anchored-overlay-for="p-anchor"]',
      );
      expect(movedParaOverlay?.getAttribute('data-block-index')).toBe('0');
      expect(movedParaOverlay?.style.top).toBe('0px');
      const movedCodeEl = screen.getByTestId('code-block-node');
      expect(
        movedCodeEl.querySelector('[data-testid="anchored-sketch-cb-anchor"]'),
      ).toBeTruthy();
    });

    paraTop = 190;
    codeTop = 100;

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'ArrowUp',
          altKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(editor.state.doc.child(0).attrs.id).toBe('cb-anchor');
  });

  it('FD-05: holding pen still >= 400 ms snaps to Rect/Line/Arrow/Ellipse and Shift disables snapping', async () => {
    await mountWorkspaceApp();

    const ruledBody = screen.getByTestId('register-ruled-body');
    vi.spyOn(ruledBody, 'getBoundingClientRect').mockReturnValue(
      makeRectMock(56, 100, 672, 400),
    );

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 't',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    vi.useFakeTimers();
    const viewport = screen.getByTestId('register-scroll-viewport');

    act(() => {
      drawPenPath(
        viewport,
        [
          [80, 120],
          [200, 122],
          [198, 200],
          [82, 198],
          [80, 120],
        ],
        { release: false },
      );
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(410);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByTestId('freedraw-snap-badge').textContent).toBe(
      'Snapped: Rect',
    );

    await act(async () => {
      viewport.dispatchEvent(
        createSyntheticPointerEvent('pointerup', {
          pointerType: 'pen',
          buttons: 0,
          clientX: 80,
          clientY: 120,
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const sketchBlock = screen.getByTestId('sketch-block');
    const sketchId = sketchBlock.getAttribute('data-block-id') ?? '';
    const snappedRectPoints =
      useInkStore.getState().sketchEntries.get(sketchId)?.strokes[0]?.points ??
      [];
    expect(snappedRectPoints.length).toBeGreaterThan(20);

    vi.spyOn(sketchBlock, 'getBoundingClientRect').mockReturnValue(
      makeRectMock(56, 100, 672, 160),
    );

    act(() => {
      drawPenPath(
        viewport,
        [
          [90, 130],
          [210, 130],
          [210, 210],
          [90, 210],
          [90, 130],
        ],
        { shiftKey: true, release: false },
      );
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
      await Promise.resolve();
    });

    expect(screen.queryByTestId('freedraw-snap-badge')).toBeNull();

    await act(async () => {
      viewport.dispatchEvent(
        createSyntheticPointerEvent('pointerup', {
          pointerType: 'pen',
          buttons: 0,
          shiftKey: true,
          clientX: 90,
          clientY: 130,
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const unSnappedStroke =
      useInkStore.getState().sketchEntries.get(sketchId)?.strokes[1]?.points ??
      [];
    expect(unSnappedStroke).toHaveLength(15);

    act(() => {
      drawPenPath(
        viewport,
        [
          [85, 225],
          [190, 226],
        ],
        { release: false },
      );
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(410);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByTestId('freedraw-snap-badge').textContent).toBe(
      'Snapped: Line',
    );
    await act(async () => {
      viewport.dispatchEvent(
        createSyntheticPointerEvent('pointerup', {
          pointerType: 'pen',
          buttons: 0,
          clientX: 190,
          clientY: 226,
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    act(() => {
      drawPenPath(
        viewport,
        [
          [90, 250],
          [190, 250],
          [175, 238],
          [190, 250],
          [175, 262],
        ],
        { release: false },
      );
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(410);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByTestId('freedraw-snap-badge').textContent).toBe(
      'Snapped: Arrow',
    );
    await act(async () => {
      viewport.dispatchEvent(
        createSyntheticPointerEvent('pointerup', {
          pointerType: 'pen',
          buttons: 0,
          clientX: 175,
          clientY: 262,
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    const ovalPts: Array<readonly [number, number]> = [];
    for (let i = 0; i <= 24; i += 1) {
      const a = (i / 24) * Math.PI * 2;
      ovalPts.push([280 + Math.cos(a) * 35, 180 + Math.sin(a) * 25]);
    }
    act(() => {
      drawPenPath(viewport, ovalPts, { release: false });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(410);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByTestId('freedraw-snap-badge').textContent).toBe(
      'Snapped: Ellipse',
    );
    await act(async () => {
      const lastOval = ovalPts[ovalPts.length - 1] ?? [280, 180];
      viewport.dispatchEvent(
        createSyntheticPointerEvent('pointerup', {
          pointerType: 'pen',
          buttons: 0,
          clientX: lastOval[0],
          clientY: lastOval[1],
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(sketchBlock.querySelectorAll('path')).toHaveLength(5);
  });

  it('FD-06, ER-01, ER-02: lasso selects, moves, copies, pastes, deletes, erases strokes, and Ctrl+Z undoes every step', async () => {
    await mountWorkspaceApp();

    const ruledBody = screen.getByTestId('register-ruled-body');
    vi.spyOn(ruledBody, 'getBoundingClientRect').mockReturnValue(
      makeRectMock(56, 100, 672, 400),
    );

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 't',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    const viewport = screen.getByTestId('register-scroll-viewport');

    await act(async () => {
      drawPenPath(viewport, [
        [80, 130],
        [130, 130],
        [130, 160],
      ]);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const sketchBlock = screen.getByTestId('sketch-block');
    const sketchId = sketchBlock.getAttribute('data-block-id') ?? '';
    vi.spyOn(sketchBlock, 'getBoundingClientRect').mockReturnValue(
      makeRectMock(56, 100, 672, 140),
    );

    await act(async () => {
      drawPenPath(viewport, [
        [240, 130],
        [290, 130],
        [290, 160],
      ]);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(sketchBlock.querySelectorAll('path')).toHaveLength(2);
    const firstStrokeId =
      useInkStore.getState().sketchEntries.get(sketchId)?.strokes[0]?.id ?? '';

    await act(async () => {
      drawPenPath(
        viewport,
        [
          [70, 115],
          [150, 115],
          [150, 175],
          [70, 175],
        ],
        { buttons: 2 },
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(useInkStore.getState().lassoedSketchSelection?.strokeIds).toEqual([
      firstStrokeId,
    ]);
    expect(screen.getByTestId('sketch-lasso-box')).toBeTruthy();

    const startXBeforeMove =
      useInkStore.getState().sketchEntries.get(sketchId)?.strokes[0]
        ?.points[0] ?? 0;

    await act(async () => {
      drawPenPath(viewport, [
        [100, 140],
        [140, 160],
      ]);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const startXAfterMove =
      useInkStore.getState().sketchEntries.get(sketchId)?.strokes[0]
        ?.points[0] ?? 0;
    expect(startXAfterMove).toBeCloseTo(startXBeforeMove + 40, 1);

    const lassoBox = screen.getByTestId('sketch-lasso-box');
    await act(async () => {
      lassoBox.dispatchEvent(
        createSyntheticPointerEvent('pointerdown', {
          pointerType: 'mouse',
          buttons: 1,
          clientX: 150,
          clientY: 160,
        }),
      );
      window.dispatchEvent(
        createSyntheticPointerEvent('pointerup', {
          pointerType: 'mouse',
          buttons: 0,
          clientX: 160,
          clientY: 170,
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    const startXAfterMouseDrag =
      useInkStore.getState().sketchEntries.get(sketchId)?.strokes[0]
        ?.points[0] ?? 0;
    expect(startXAfterMouseDrag).toBeCloseTo(startXAfterMove + 10, 1);

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(useInkStore.getState().lassoedSketchSelection).toBeNull();
    expect(useModeStore.getState().mode).toBe('draw');

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'F13',
          bubbles: true,
          cancelable: true,
        }),
      );
      drawPenPath(viewport, [
        [110, 130],
        [205, 130],
        [205, 200],
        [110, 200],
      ]);
      window.dispatchEvent(
        new KeyboardEvent('keyup', {
          key: 'F13',
          bubbles: true,
          cancelable: true,
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(useInkStore.getState().lassoedSketchSelection?.strokeIds).toEqual([
      firstStrokeId,
    ]);

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'c',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(useInkStore.getState().copiedSketchStrokes).toHaveLength(1);

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'v',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(sketchBlock.querySelectorAll('path')).toHaveLength(3);

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Backspace',
          bubbles: true,
          cancelable: true,
        }),
      );
      await Promise.resolve();
    });
    expect(sketchBlock.querySelectorAll('path')).toHaveLength(2);
    expect(useInkStore.getState().lassoedSketchSelection).toBeNull();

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
    expect(sketchBlock.querySelectorAll('path')).toHaveLength(3);

    await act(async () => {
      drawPenPath(
        viewport,
        [
          [265, 130],
          [265, 132],
        ],
        { altKey: true },
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(sketchBlock.querySelectorAll('path')).toHaveLength(2);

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
    expect(sketchBlock.querySelectorAll('path')).toHaveLength(3);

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

    await act(async () => {
      drawPenPath(viewport, [
        [265, 130],
        [265, 132],
      ]);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(sketchBlock.querySelectorAll('path')).toHaveLength(2);
  });

  it('P4 Gate: creates Quick Sort from Algorithm topic template, adds ink words + code + free-draw sketch + anchored stroke, saves & reloads', async () => {
    const base = createMemoryIpcAdapter();
    const savePayloads: SavePagePayload[] = [];
    setIpcAdapter({
      ...base,
      savePage: async (payload) => {
        savePayloads.push(payload);
        return base.savePage(payload);
      },
    });

    await mountWorkspaceApp();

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
      expect(screen.getByTestId('template-item-algorithm')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('template-item-algorithm'));
    });

    await waitFor(() => {
      expect(usePageStore.getState().activePage?.template).toBe('algorithm');
    });

    const pageId = usePageStore.getState().activePage?.id ?? '';
    const titleInput = screen.getByTestId(
      'page-title-input',
    ) as HTMLInputElement;
    await waitFor(() => {
      expect(document.activeElement).toBe(titleInput);
    });
    act(() => {
      fireEvent.change(titleInput, { target: { value: 'Quick Sort' } });
      fireEvent.keyDown(titleInput, { key: 'Enter' });
    });

    const editor = useEditorUiStore.getState().activeEditor as Editor;
    act(() => {
      const codePos = (() => {
        let found = -1;
        editor.state.doc.descendants((node, pos) => {
          if (node.type.name === 'codeBlock' && found === -1) {
            found = pos;
            return false;
          }
          return true;
        });
        return found;
      })();
      if (codePos >= 0) {
        const tr = editor.state.tr.insertText(
          'void quickSort(vector<int>& a, int l, int r) {}',
          codePos + 1,
        );
        editor.view.dispatch(tr);
      }
      editor.commands.setTextSelection(1);
    });

    const strip = screen.getByTestId('writing-strip');
    vi.spyOn(strip, 'getBoundingClientRect').mockReturnValue(
      makeRectMock(0, 0, 640, 220),
    );
    const stripCanvas = screen.getByTestId('writing-strip-canvas');
    act(() => {
      drawPenPath(stripCanvas, [
        [30, 115],
        [45, 145],
        [60, 115],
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

    expect(
      document.querySelectorAll('[data-ink-word-id]').length,
    ).toBeGreaterThanOrEqual(1);

    const codeBlockEl = screen.getByTestId('code-block-node');
    const codeBlockId = codeBlockEl.getAttribute('data-block-id') ?? '';
    const ruledBody = screen.getByTestId('register-ruled-body');
    vi.spyOn(ruledBody, 'getBoundingClientRect').mockReturnValue(
      makeRectMock(56, 100, 672, 360),
    );
    vi.spyOn(codeBlockEl, 'getBoundingClientRect').mockReturnValue(
      makeRectMock(56, 160, 672, 90),
    );

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 't',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    const viewport = screen.getByTestId('register-scroll-viewport');

    await act(async () => {
      drawPenPath(viewport, [
        [100, 180],
        [180, 210],
      ]);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.getByTestId(`anchored-sketch-${codeBlockId}`)).toBeTruthy();
    });

    await act(async () => {
      drawPenPath(viewport, [
        [90, 320],
        [200, 320],
        [200, 380],
        [90, 380],
        [90, 320],
      ]);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.getByTestId('sketch-block')).toBeTruthy();
    });

    await act(async () => {
      await usePageStore.getState().flushSave();
    });

    const lastSave = savePayloads.at(-1);
    expect(lastSave).toBeDefined();
    expect(lastSave?.title).toBe('Quick Sort');
    expect(lastSave?.inkUpserts.length).toBeGreaterThanOrEqual(1);
    expect(lastSave?.sketchUpserts.length).toBe(2);

    const persisted = await getPage(pageId);
    expect(persisted.title).toBe('Quick Sort');
    expect(persisted.docJson).toContain('quickSort');
    expect(persisted.inkWords.length).toBeGreaterThanOrEqual(1);
    expect(persisted.sketches).toHaveLength(2);

    await act(async () => {
      await usePageStore.getState().openPage(null);
      await usePageStore.getState().openPage(pageId);
    });

    await waitFor(() => {
      expect(screen.getByTestId(`anchored-sketch-${codeBlockId}`)).toBeTruthy();
      expect(screen.getByTestId('sketch-block')).toBeTruthy();
    });

    expect(
      screen
        .getByTestId(`anchored-sketch-${codeBlockId}`)
        .querySelectorAll('path'),
    ).toHaveLength(1);
    expect(
      screen.getByTestId('sketch-block').querySelectorAll('path'),
    ).toHaveLength(1);
  });
});
