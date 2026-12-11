import { useCallback, useEffect, useRef } from 'react';
import {
  collectSelectedInkWords,
  deleteInkWordsByIds,
  insertInkWordsAtCaret,
  setInkColor,
} from '../editor/extensions/BlockActions';
import { InkRenderer } from '../gpu/inkRenderer';
import {
  type StripControlHandler,
  type StripSurfaceHandler,
  setActiveStripSurface,
  setStripControl,
} from '../input/stripSurfaceBridge';
import { clearDraft, getDraft, saveDraft } from '../ipc/client';
import type { LayoutParamsInput } from '../ipc/types';
import { perfTracker } from '../perf/perfTracker';
import {
  formatShortcutLabel,
  getEffectiveShortcut,
} from '../settings/keymapStore';
import { useEditorUiStore } from '../stores/editorUiStore';
import { type EffectivePenMode, useModeStore } from '../stores/modeStore';
import {
  SIZE_LEVEL_FACTORS,
  SIZE_LEVEL_LABELS,
  SIZE_LEVEL_NAMES,
  useSettingsStore,
} from '../stores/settingsStore';
import { type InkColor, useSizeStore } from '../stores/sizeStore';
import { HighlighterIcon, PenNibIcon } from '../theme/icons';
import {
  decodeStrokes,
  encodeStrokes,
  normalizeLine,
  warmupInkEngine,
} from './inkEngine';

export interface WritingStripProps {
  pageId: string;
  ruleSpacing: number;
}

interface CommittedWordSpan {
  id: string;
  minX: number;
  maxX: number;
}

const INK_COLOR_RGBA: Record<
  InkColor,
  readonly [number, number, number, number]
> = {
  0: [0.902, 0.902, 0.89, 1],
  1: [0.431, 0.659, 0.996, 1],
  2: [0.949, 0.467, 0.478, 1],
  3: [0.961, 0.843, 0.431, 0.28],
};

const INK_COLOR_CSS: Record<InkColor, string> = {
  0: 'var(--ink-white)',
  1: 'var(--ink-blue)',
  2: 'var(--ink-red)',
  3: '#F5D76E',
};

const INK_COLOR_META: Record<InkColor, { label: string; commandId?: string }> =
  {
    0: { label: 'Pen', commandId: 'ink.colorWhite' },
    1: { label: 'Blue ink' },
    2: { label: 'Red pen', commandId: 'ink.colorRed' },
    3: { label: 'Highlighter', commandId: 'ink.colorHighlight' },
  };

function inkColorTitle(color: InkColor): string {
  const meta = INK_COLOR_META[color];
  if (!meta.commandId) {
    return meta.label;
  }
  const shortcut = formatShortcutLabel(getEffectiveShortcut(meta.commandId));
  return shortcut ? `${meta.label} (${shortcut})` : meta.label;
}

const STRIP_COLOR_CHOICES: readonly InkColor[] = [0, 2, 3];

function getHoverColor(mode: EffectivePenMode): string {
  switch (mode) {
    case 'draw':
      return 'var(--mode-draw)';
    case 'erase':
      return 'var(--mode-erase)';
    case 'lasso':
      return 'var(--accent)';
    case 'write':
      return 'var(--mode-write, var(--ink-white))';
  }
}

function getModeLabel(mode: EffectivePenMode): {
  word: string;
  color: string;
} {
  switch (mode) {
    case 'draw':
      return { word: 'Draw', color: 'var(--mode-draw)' };
    case 'erase':
      return { word: 'Erase', color: 'var(--mode-erase)' };
    case 'lasso':
      return { word: 'Lasso', color: 'var(--accent)' };
    case 'write':
      return {
        word: 'Write',
        color: 'var(--mode-write, var(--ink-white))',
      };
  }
}

function hitTestStrokeIndex(
  strokes: Float32Array[],
  x: number,
  y: number,
  radius: number,
): number[] {
  const rSq = radius * radius;
  const hit: number[] = [];
  for (let s = 0; s < strokes.length; s += 1) {
    const pts = strokes[s];
    if (!pts) {
      continue;
    }
    const count = Math.floor(pts.length / 3);
    let touched = false;
    if (count === 1) {
      const dx = (pts[0] ?? 0) - x;
      const dy = (pts[1] ?? 0) - y;
      touched = dx * dx + dy * dy <= rSq;
    } else {
      for (let i = 0; i < count - 1; i += 1) {
        const ax = pts[i * 3] ?? 0;
        const ay = pts[i * 3 + 1] ?? 0;
        const bx = pts[(i + 1) * 3] ?? 0;
        const by = pts[(i + 1) * 3 + 1] ?? 0;
        const dx = bx - ax;
        const dy = by - ay;
        const lenSq = dx * dx + dy * dy;
        const t =
          lenSq <= 1e-6
            ? 0
            : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / lenSq));
        const px = ax + t * dx;
        const py = ay + t * dy;
        if ((x - px) * (x - px) + (y - py) * (y - py) <= rSq) {
          touched = true;
          break;
        }
      }
    }
    if (touched) {
      hit.push(s);
    }
  }
  return hit;
}

function resolveScratchOutTargets(
  hitRect: { x: number; y: number; w: number; h: number },
  lastCommitted: CommittedWordSpan[],
): string[] {
  const editor = useEditorUiStore.getState().activeEditor;
  if (!editor) {
    return [];
  }

  const selected = collectSelectedInkWords(editor);
  if (selected.length > 0) {
    return selected
      .map((item) =>
        typeof item.node.attrs.id === 'string' ? item.node.attrs.id : '',
      )
      .filter((id) => id.length > 0);
  }

  const existingIds = new Set<string>();
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'inkWord' && typeof node.attrs.id === 'string') {
      existingIds.add(node.attrs.id);
      return false;
    }
    return true;
  });

  const liveLast = lastCommitted.filter((span) => existingIds.has(span.id));
  if (liveLast.length > 0) {
    const pad = 20;
    const hitLeft = hitRect.x - pad;
    const hitRight = hitRect.x + hitRect.w + pad;
    const overlapped = liveLast
      .filter((span) => span.maxX >= hitLeft && span.minX <= hitRight)
      .map((span) => span.id);
    if (overlapped.length > 0) {
      return overlapped;
    }
    return liveLast.map((span) => span.id);
  }

  const { selection } = editor.state;
  const $from = selection.$from;
  const before = $from.nodeBefore;
  if (
    before &&
    before.type.name === 'inkWord' &&
    typeof before.attrs.id === 'string'
  ) {
    return [before.attrs.id];
  }

  const parent = $from.parent;
  const parentIds: string[] = [];
  parent.forEach((child) => {
    if (child.type.name === 'inkWord' && typeof child.attrs.id === 'string') {
      parentIds.push(child.attrs.id);
    }
  });
  if (parentIds.length > 0) {
    const lastId = parentIds[parentIds.length - 1];
    return lastId ? [lastId] : [];
  }

  return [];
}

export function WritingStrip({ pageId, ruleSpacing }: WritingStripProps) {
  const mode = useModeStore((state) => state.mode);
  const handMode = useModeStore((state) => state.handMode);
  const lassoActive = useModeStore((state) => state.lassoActive);
  const setGpuInfo = useModeStore((state) => state.setGpuInfo);

  const level = useSizeStore((state) => state.level);
  const color = useSizeStore((state) => state.color);

  const pauseCommitMs = useSettingsStore((state) => state.pauseCommitMs);
  const strokeWidths = useSettingsStore((state) => state.strokeWidths);
  const calibrationModalOpen = useSettingsStore(
    (state) => state.calibrationModalOpen,
  );

  const stripRef = useRef<HTMLDivElement | null>(null);
  const scrollLayerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hoverDotRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<InkRenderer | null>(null);

  const stripRectRef = useRef<{
    left: number;
    top: number;
    width: number;
    height: number;
  }>({
    left: 0,
    top: 0,
    width: 640,
    height: 220,
  });

  const strokesRef = useRef<Float32Array[]>([]);
  const activePointsRef = useRef<number[]>([]);
  const hasActiveStrokeRef = useRef(false);
  const strokeOriginTimeRef = useRef<number | null>(null);
  const forcedBreaksRef = useRef<number[]>([]);
  const scrollOffsetXRef = useRef(0);
  const maxWorldXRef = useRef(0);

  const pauseTimerRef = useRef<number | null>(null);
  const commitPulseTimerRef = useRef<number | null>(null);
  const draftDirtyRef = useRef(false);
  const committingRef = useRef(false);
  const mountedRef = useRef(true);
  const lastCommittedRef = useRef<CommittedWordSpan[]>([]);

  const pageIdRef = useRef(pageId);
  pageIdRef.current = pageId;
  const ruleSpacingRef = useRef(ruleSpacing);
  ruleSpacingRef.current = ruleSpacing;
  const pauseCommitMsRef = useRef(pauseCommitMs);
  pauseCommitMsRef.current = pauseCommitMs;

  const syncDomMetrics = useCallback((hasStrokes: boolean, scrollX: number) => {
    const stripEl = stripRef.current;
    if (stripEl) {
      stripEl.setAttribute('data-has-strokes', hasStrokes ? 'true' : 'false');
      stripEl.setAttribute('data-scroll-offset', String(scrollX));
    }
    const scrollLayer = scrollLayerRef.current;
    if (scrollLayer) {
      scrollLayer.style.transform = `translateX(-${scrollX}px)`;
    }
  }, []);

  const clearPauseTimer = useCallback(() => {
    if (pauseTimerRef.current !== null) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
  }, []);

  const triggerCommitPulse = useCallback(() => {
    const stripEl = stripRef.current;
    if (!stripEl) {
      return;
    }
    if (commitPulseTimerRef.current !== null) {
      window.clearTimeout(commitPulseTimerRef.current);
    }
    stripEl.removeAttribute('data-commit-pulse');
    void stripEl.offsetWidth;
    stripEl.setAttribute('data-commit-pulse', 'true');
    commitPulseTimerRef.current = window.setTimeout(() => {
      commitPulseTimerRef.current = null;
      stripRef.current?.removeAttribute('data-commit-pulse');
    }, 280);
  }, []);

  const clearStripInternal = useCallback(
    (alsoClearDraft: boolean) => {
      clearPauseTimer();
      strokesRef.current = [];
      activePointsRef.current.length = 0;
      hasActiveStrokeRef.current = false;
      strokeOriginTimeRef.current = null;
      forcedBreaksRef.current = [];
      scrollOffsetXRef.current = 0;
      maxWorldXRef.current = 0;
      draftDirtyRef.current = false;
      rendererRef.current?.setScrollOffsetX(0);
      rendererRef.current?.clear();
      syncDomMetrics(false, 0);
      if (alsoClearDraft && pageIdRef.current.length > 0) {
        void clearDraft(pageIdRef.current);
      }
    },
    [clearPauseTimer, syncDomMetrics],
  );

  const commitStrip = useCallback(
    async (
      commitMode: 'inline' | 'paragraph' | 'lineBreak',
    ): Promise<boolean> => {
      if (committingRef.current) {
        return false;
      }
      clearPauseTimer();

      const snapshotStrokes = strokesRef.current;
      if (snapshotStrokes.length === 0) {
        return false;
      }
      const snapshotBreaks = [...forcedBreaksRef.current];
      const currentPageId = pageIdRef.current;

      committingRef.current = true;
      clearStripInternal(true);

      const startMs = performance.now();
      try {
        const sizeState = useSizeStore.getState();
        const settingsState = useSettingsStore.getState();
        const params: LayoutParamsInput = {
          ruleSpacing: ruleSpacingRef.current,
          level: SIZE_LEVEL_NAMES[sizeState.level] ?? 'Body',
          strokeWidth: settingsState.strokeWidths[sizeState.level],
          slantCorrection: true,
        };

        const result = await normalizeLine(
          snapshotStrokes,
          snapshotBreaks,
          settingsState.calibration,
          params,
        );

        if (!mountedRef.current || currentPageId !== pageIdRef.current) {
          return false;
        }

        if (result.kind === 'empty') {
          return false;
        }

        if (result.kind === 'scratchOut') {
          const editor = useEditorUiStore.getState().activeEditor;
          if (editor) {
            const targets = resolveScratchOutTargets(
              result.hitRect,
              lastCommittedRef.current,
            );
            if (targets.length > 0) {
              deleteInkWordsByIds(editor, targets);
            }
          }
          lastCommittedRef.current = [];
          perfTracker.recordCommitDuration(performance.now() - startMs);
          return true;
        }

        const editor = useEditorUiStore.getState().activeEditor;
        if (editor) {
          const insertedIds = insertInkWordsAtCaret(
            editor,
            result.words,
            sizeState.level,
            sizeState.color,
            commitMode,
          );
          let minLineX = Number.POSITIVE_INFINITY;
          let maxLineX = Number.NEGATIVE_INFINITY;
          for (const stroke of snapshotStrokes) {
            const count = Math.floor(stroke.length / 3);
            for (let i = 0; i < count; i += 1) {
              const x = stroke[i * 3] ?? 0;
              if (x < minLineX) minLineX = x;
              if (x > maxLineX) maxLineX = x;
            }
          }
          const spans: CommittedWordSpan[] = [];
          const totalWidth = Math.max(
            1,
            result.words.reduce((sum, w) => sum + w.width, 0),
          );
          const lineSpan = Math.max(1, maxLineX - minLineX);
          let cursor = Number.isFinite(minLineX) ? minLineX : 0;
          for (let i = 0; i < insertedIds.length; i += 1) {
            const id = insertedIds[i];
            const word = result.words[i];
            if (!id || !word) {
              continue;
            }
            const share = (word.width / totalWidth) * lineSpan;
            spans.push({ id, minX: cursor, maxX: cursor + share });
            cursor += share;
          }
          lastCommittedRef.current = spans;
          triggerCommitPulse();
        }

        if (currentPageId === pageIdRef.current) {
          void useSettingsStore
            .getState()
            .updateCalibration(result.updatedCalibration);
        }
        perfTracker.recordCommitDuration(performance.now() - startMs);
        return true;
      } finally {
        committingRef.current = false;
      }
    },
    [clearPauseTimer, clearStripInternal, triggerCommitPulse],
  );

  const armPauseTimer = useCallback(() => {
    clearPauseTimer();
    if (strokesRef.current.length === 0) {
      return;
    }
    pauseTimerRef.current = window.setTimeout(() => {
      pauseTimerRef.current = null;
      void commitStrip('inline');
    }, pauseCommitMsRef.current);
  }, [clearPauseTimer, commitStrip]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) {
      return;
    }
    renderer.setStrokeWidth(strokeWidths[level]);
    renderer.setStrokeColorRgba(INK_COLOR_RGBA[color]);
  }, [level, color, strokeWidths]);

  useEffect(() => {
    if (calibrationModalOpen) {
      return;
    }

    const canvas = canvasRef.current;
    const stripEl = stripRef.current;
    if (!canvas || !stripEl) {
      return;
    }

    const refreshRect = () => {
      const rect = stripEl.getBoundingClientRect();
      stripRectRef.current.left = rect.left;
      stripRectRef.current.top = rect.top;
      stripRectRef.current.width =
        rect.width > 0 ? rect.width : stripEl.clientWidth || 640;
      stripRectRef.current.height =
        rect.height > 0 ? rect.height : stripEl.clientHeight || 220;
    };

    refreshRect();

    const sizeState = useSizeStore.getState();
    const initialWidth =
      useSettingsStore.getState().strokeWidths[sizeState.level];
    void warmupInkEngine();

    const renderer = new InkRenderer(canvas, {
      strokeWidth: initialWidth,
      strokeColorRgba: [...INK_COLOR_RGBA[sizeState.color]],
      onGpuInfo: (info) => {
        setGpuInfo(info);
      },
    });
    rendererRef.current = renderer;
    void renderer.init();

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            refreshRect();
            renderer.resize();
          })
        : null;
    resizeObserver?.observe(stripEl);

    window.addEventListener('resize', refreshRect);
    window.addEventListener('scroll', refreshRect, true);

    const advanceScrollIfNeeded = () => {
      const width =
        stripRectRef.current.width > 0 ? stripRectRef.current.width : 640;
      if (maxWorldXRef.current - scrollOffsetXRef.current > width * 0.75) {
        const nextScroll = Math.max(
          0,
          Math.round(maxWorldXRef.current - width * 0.45),
        );
        scrollOffsetXRef.current = nextScroll;
        renderer.setScrollOffsetX(nextScroll);
        syncDomMetrics(strokesRef.current.length > 0, nextScroll);
      }
    };

    const handler: StripSurfaceHandler = {
      onHover: (clientX, clientY, effectiveMode) => {
        const dot = hoverDotRef.current;
        if (!dot) {
          return;
        }
        const x = clientX - stripRectRef.current.left;
        const y = clientY - stripRectRef.current.top;
        dot.style.opacity = '0.6';
        dot.style.backgroundColor = getHoverColor(effectiveMode);
        dot.style.transform = `translate3d(${x - 3}px, ${y - 3}px, 0)`;
      },
      onHoverLeave: () => {
        const dot = hoverDotRef.current;
        if (dot) {
          dot.style.opacity = '0';
        }
      },
      onStrokeStart: (clientX, clientY, t) => {
        refreshRect();
        clearPauseTimer();
        if (hoverDotRef.current) {
          hoverDotRef.current.style.opacity = '0';
        }
        if (strokeOriginTimeRef.current === null) {
          strokeOriginTimeRef.current = t;
        }
        const relT = Math.max(0, t - strokeOriginTimeRef.current);
        const worldX =
          clientX - stripRectRef.current.left + scrollOffsetXRef.current;
        const y = clientY - stripRectRef.current.top;
        if (worldX > maxWorldXRef.current) {
          maxWorldXRef.current = worldX;
        }
        activePointsRef.current.length = 0;
        activePointsRef.current.push(worldX, y, relT);
        hasActiveStrokeRef.current = true;
        renderer.beginStroke(worldX, y, relT);
        syncDomMetrics(true, scrollOffsetXRef.current);
      },
      onStrokeMove: (clientX, clientY, t) => {
        if (!hasActiveStrokeRef.current) {
          return;
        }
        const origin = strokeOriginTimeRef.current ?? t;
        const relT = Math.max(0, t - origin);
        const worldX =
          clientX - stripRectRef.current.left + scrollOffsetXRef.current;
        const y = clientY - stripRectRef.current.top;
        if (worldX > maxWorldXRef.current) {
          maxWorldXRef.current = worldX;
        }
        activePointsRef.current.push(worldX, y, relT);
        renderer.appendPoint(worldX, y, relT);
      },
      onStrokePredicted: (predicted) => {
        renderer.setPredictedFromPointerEvents(
          predicted,
          stripRectRef.current.left - scrollOffsetXRef.current,
          stripRectRef.current.top,
        );
      },
      onStrokeEnd: () => {
        renderer.endStroke();
        if (hasActiveStrokeRef.current && activePointsRef.current.length >= 3) {
          strokesRef.current.push(new Float32Array(activePointsRef.current));
          draftDirtyRef.current = true;
        }
        activePointsRef.current.length = 0;
        hasActiveStrokeRef.current = false;
        advanceScrollIfNeeded();
        syncDomMetrics(strokesRef.current.length > 0, scrollOffsetXRef.current);
        armPauseTimer();
      },
      onEraseStart: (clientX, clientY) => {
        refreshRect();
        clearPauseTimer();
        const worldX =
          clientX - stripRectRef.current.left + scrollOffsetXRef.current;
        const y = clientY - stripRectRef.current.top;
        renderer.eraseAt(worldX, y, 12);
        const hitIndices = hitTestStrokeIndex(
          strokesRef.current,
          worldX,
          y,
          12,
        );
        if (hitIndices.length > 0) {
          const hitSet = new Set(hitIndices);
          strokesRef.current = strokesRef.current.filter(
            (_, idx) => !hitSet.has(idx),
          );
          forcedBreaksRef.current = forcedBreaksRef.current.filter(
            (idx) => idx > 0 && idx < strokesRef.current.length,
          );
          draftDirtyRef.current = true;
          syncDomMetrics(
            strokesRef.current.length > 0,
            scrollOffsetXRef.current,
          );
        }
      },
      onEraseMove: (clientX, clientY) => {
        const worldX =
          clientX - stripRectRef.current.left + scrollOffsetXRef.current;
        const y = clientY - stripRectRef.current.top;
        renderer.eraseAt(worldX, y, 12);
        const hitIndices = hitTestStrokeIndex(
          strokesRef.current,
          worldX,
          y,
          12,
        );
        if (hitIndices.length > 0) {
          const hitSet = new Set(hitIndices);
          strokesRef.current = strokesRef.current.filter(
            (_, idx) => !hitSet.has(idx),
          );
          forcedBreaksRef.current = forcedBreaksRef.current.filter(
            (idx) => idx > 0 && idx < strokesRef.current.length,
          );
          draftDirtyRef.current = true;
          syncDomMetrics(
            strokesRef.current.length > 0,
            scrollOffsetXRef.current,
          );
        }
      },
      onEraseEnd: () => {
        if (strokesRef.current.length > 0) {
          armPauseTimer();
        } else if (pageIdRef.current.length > 0) {
          draftDirtyRef.current = false;
          void clearDraft(pageIdRef.current);
        }
      },
    };

    const control: StripControlHandler = {
      hasStrokes: () =>
        strokesRef.current.length > 0 || hasActiveStrokeRef.current,
      commit: (commitMode) => commitStrip(commitMode),
      forceWordBreak: () => {
        const count = strokesRef.current.length;
        if (count === 0) {
          return false;
        }
        const existing = forcedBreaksRef.current;
        if (existing[existing.length - 1] !== count) {
          existing.push(count);
        }
        armPauseTimer();
        return true;
      },
      clear: () => {
        if (strokesRef.current.length === 0 && !hasActiveStrokeRef.current) {
          return false;
        }
        clearStripInternal(true);
        return true;
      },
    };

    setActiveStripSurface(handler);
    setStripControl(control);

    const draftInterval = window.setInterval(() => {
      if (
        draftDirtyRef.current &&
        strokesRef.current.length > 0 &&
        pageIdRef.current.length > 0
      ) {
        draftDirtyRef.current = false;
        const targetPage = pageIdRef.current;
        const snapshot = [...strokesRef.current];
        void encodeStrokes(snapshot).then((bytes) => {
          if (targetPage === pageIdRef.current && bytes.length > 0) {
            return saveDraft(targetPage, bytes);
          }
          return undefined;
        });
      }
    }, 200);

    return () => {
      if (
        draftDirtyRef.current &&
        strokesRef.current.length > 0 &&
        pageIdRef.current.length > 0
      ) {
        draftDirtyRef.current = false;
        const targetPage = pageIdRef.current;
        const snapshot = [...strokesRef.current];
        void encodeStrokes(snapshot).then((bytes) => {
          if (bytes.length > 0) {
            return saveDraft(targetPage, bytes);
          }
          return undefined;
        });
      }
      window.clearInterval(draftInterval);
      clearPauseTimer();
      setActiveStripSurface(null);
      setStripControl(null);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', refreshRect);
      window.removeEventListener('scroll', refreshRect, true);
      renderer.destroy();
      rendererRef.current = null;
    };
  }, [
    calibrationModalOpen,
    setGpuInfo,
    clearPauseTimer,
    armPauseTimer,
    commitStrip,
    clearStripInternal,
    syncDomMetrics,
  ]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (commitPulseTimerRef.current !== null) {
        window.clearTimeout(commitPulseTimerRef.current);
        commitPulseTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    clearStripInternal(false);
    lastCommittedRef.current = [];
    if (pageId.length === 0) {
      return;
    }

    void (async () => {
      try {
        const bytes = await getDraft(pageId);
        if (cancelled || !bytes || bytes.length === 0) {
          return;
        }
        const restored = await decodeStrokes(bytes);
        if (cancelled || restored.length === 0) {
          return;
        }
        strokesRef.current = restored;
        let maxX = 0;
        const renderer = rendererRef.current;
        for (const stroke of restored) {
          const count = Math.floor(stroke.length / 3);
          if (count === 0) {
            continue;
          }
          const x0 = stroke[0] ?? 0;
          const y0 = stroke[1] ?? 0;
          const t0 = stroke[2] ?? 0;
          if (x0 > maxX) maxX = x0;
          renderer?.beginStroke(x0, y0, t0);
          for (let i = 1; i < count; i += 1) {
            const x = stroke[i * 3] ?? 0;
            const y = stroke[i * 3 + 1] ?? 0;
            const t = stroke[i * 3 + 2] ?? 0;
            if (x > maxX) maxX = x;
            renderer?.appendPoint(x, y, t);
          }
          renderer?.endStroke();
        }
        maxWorldXRef.current = maxX;
        const width =
          stripRectRef.current.width > 0 ? stripRectRef.current.width : 640;
        const nextScroll =
          maxX > width * 0.75
            ? Math.max(0, Math.round(maxX - width * 0.45))
            : 0;
        scrollOffsetXRef.current = nextScroll;
        renderer?.setScrollOffsetX(nextScroll);
        syncDomMetrics(true, nextScroll);
      } catch {
        syncDomMetrics(false, 0);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pageId, clearStripInternal, syncDomMetrics]);

  const effectiveBadgeMode: EffectivePenMode = lassoActive ? 'lasso' : mode;
  const modeMeta =
    handMode && effectiveBadgeMode === 'write'
      ? { word: 'Hand', color: 'var(--mode-hand, var(--accent))' }
      : getModeLabel(effectiveBadgeMode);
  const sizeLabel = SIZE_LEVEL_LABELS[level] ?? 'Body';
  const factor = SIZE_LEVEL_FACTORS[level] ?? 0.45;
  const guideHeightPx = Math.max(
    18,
    Math.min(110, Math.round(ruleSpacing * (factor / 0.45) * 1.15)),
  );

  return (
    <section
      ref={stripRef}
      data-testid="writing-strip"
      data-writing-strip="true"
      data-has-strokes="false"
      data-scroll-offset="0"
      aria-label="Writing strip"
      style={{ height: 'max(220px, 33vh)' }}
      className="ink-surface atelier-desk-tray shrink-0 relative w-full border-t border-[var(--line-strong)] bg-[var(--bg-pane2)] overflow-hidden"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 h-6 left-[56px] w-px bg-[var(--margin)] opacity-60"
      />

      <div
        ref={scrollLayerRef}
        data-testid="strip-scroll-layer"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
      >
        <div
          data-testid="strip-xheight-guide"
          data-guide-height={String(guideHeightPx)}
          style={{ top: `calc(72% - ${guideHeightPx}px)` }}
          className="absolute left-0 right-0 border-t border-dashed border-[var(--rule)]"
        />
        <div
          data-testid="strip-baseline-guide"
          style={{ top: '72%' }}
          className="absolute left-0 right-0 h-px bg-[var(--line-strong)]"
        />
      </div>

      <canvas
        ref={canvasRef}
        data-testid="writing-strip-canvas"
        className="ink-surface absolute inset-0 w-full h-full block"
      />

      <div
        ref={hoverDotRef}
        data-testid="strip-hover-dot"
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 w-[6px] h-[6px] rounded-full opacity-0 transition-[background-color,opacity] duration-[160ms]"
        style={{
          backgroundColor: 'var(--ink-white)',
          willChange: 'transform',
        }}
      />

      <span className="pointer-events-none select-none absolute bottom-2.5 left-4 z-10 text-[12px] tracking-[0.02em] text-[var(--text-faint)]">
        Ink Desk
      </span>

      <div
        style={{
          boxShadow:
            'inset 0 1px 0 var(--surface-highlight), var(--shadow-sheet)',
        }}
        className="absolute top-3 right-4 z-10 flex items-center gap-1.5 p-1 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-raised)]"
      >
        <fieldset
          className="m-0 p-0 border-0 flex items-center gap-1"
          aria-label="Ink colors"
        >
          {STRIP_COLOR_CHOICES.map((colorIdx) => {
            const active = color === colorIdx;
            const colorTitle = inkColorTitle(colorIdx);
            const Icon = colorIdx === 3 ? HighlighterIcon : PenNibIcon;
            return (
              <button
                key={colorIdx}
                type="button"
                data-testid={`strip-color-${colorIdx}`}
                title={colorTitle}
                aria-label={colorTitle}
                aria-pressed={active}
                onClick={() => {
                  setInkColor(
                    useEditorUiStore.getState().activeEditor,
                    colorIdx,
                  );
                }}
                className={`w-6 h-6 rounded-[6px] border p-0 flex items-center justify-center transition-[color,background-color,border-color,transform] duration-[160ms] active:scale-[0.97] cursor-pointer ${
                  active
                    ? 'bg-[var(--accent-subtle)]'
                    : 'bg-transparent hover:bg-[var(--bg-hover)]'
                }`}
                style={{
                  borderColor: active ? 'var(--accent)' : 'transparent',
                  color: INK_COLOR_CSS[colorIdx],
                }}
              >
                <Icon size={13} />
              </button>
            );
          })}
        </fieldset>

        <span aria-hidden="true" className="w-px h-4 bg-[var(--line)]" />

        <button
          type="button"
          data-testid="strip-clear-btn"
          onClick={() => clearStripInternal(true)}
          title={`Clear strip (${formatShortcutLabel(getEffectiveShortcut('strip.clear')) || 'Esc'})`}
          className="h-6 px-2 rounded-[6px] border border-transparent bg-transparent text-[12px] tabular-nums text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--bg-hover)] transition-[color,background-color,transform] duration-[160ms] active:scale-[0.97] cursor-pointer"
        >
          Clear
        </button>

        <div
          data-testid="strip-mode-badge"
          className="pointer-events-none h-6 px-2 rounded-[6px] border text-[12px] font-medium tabular-nums inline-flex items-center transition-colors duration-[160ms]"
          style={{
            borderColor: modeMeta.color,
            color: modeMeta.color,
            backgroundColor: 'var(--bg-code)',
          }}
        >
          {sizeLabel} · {modeMeta.word}
        </div>
      </div>
    </section>
  );
}
