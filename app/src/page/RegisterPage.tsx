import { useEffect, useMemo, useRef, useState } from 'react';
import { FindOnPageBar } from '../components/FindOnPageBar';
import { PenBar } from '../components/PenBar';
import { scrollElementIntoViewSafe } from '../components/pageCatalog';
import { FreeDrawOverlay } from '../draw/FreeDrawOverlay';
import { ParagraphAnchoredOverlays } from '../draw/ParagraphAnchoredOverlays';
import {
  eraseSketchAtPoint,
  registerSketchContextProviders,
} from '../draw/sketchActions';
import {
  deleteInkWordsByIds,
  selectInkWordsByIds,
} from '../editor/extensions/BlockActions';
import { extractPageIdFromLinkHref } from '../editor/extensions/PageLinkMark';
import { SumiEditor } from '../editor/SumiEditor';
import {
  type StripSurfaceHandler,
  setActivePagePanHandler,
  setActivePageSurface,
} from '../input/stripSurfaceBridge';
import { listBacklinks } from '../ipc/client';
import type { BacklinkSummary } from '../ipc/types';
import {
  type RuleStyle,
  ruleSpacingForStyle,
  useLayoutStore,
} from '../panes/layoutStore';
import { useEditorUiStore } from '../stores/editorUiStore';
import { type EffectivePenMode, useModeStore } from '../stores/modeStore';
import { usePageStore } from '../stores/pageStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useTreeStore } from '../stores/treeStore';
import { pointInPolygon } from '../strip/inkEngine';
import { WritingStrip } from '../strip/WritingStrip';
import { ExpandIcon, SearchIcon } from '../theme/icons';
import { EmptyStatePanel } from './EmptyStatePanel';
import { PageHeader } from './PageHeader';
import { SavedIndicator } from './SavedIndicator';

const RULE_SPACING_OPTIONS = [24, 28, 32, 36] as const;

const HORIZONTAL_RULES =
  'repeating-linear-gradient(to bottom, transparent 0, transparent calc(var(--rule-spacing) - 1px), var(--rule) calc(var(--rule-spacing) - 1px), var(--rule) var(--rule-spacing))';

const VERTICAL_RULES =
  'repeating-linear-gradient(to right, transparent 0, transparent calc(var(--rule-spacing) - 1px), var(--rule) calc(var(--rule-spacing) - 1px), var(--rule) var(--rule-spacing))';

const RULE_BACKGROUNDS: Record<RuleStyle, string> = {
  wide: HORIZONTAL_RULES,
  college: HORIZONTAL_RULES,
  grid: `${HORIZONTAL_RULES}, ${VERTICAL_RULES}`,
  none: 'none',
};

function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const ccw = (
    p1x: number,
    p1y: number,
    p2x: number,
    p2y: number,
    p3x: number,
    p3y: number,
  ) => (p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x);
  return (
    ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) &&
    ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy)
  );
}

function rectOverlapsLasso(
  rect: DOMRect,
  polygon: ReadonlyArray<{ x: number; y: number }>,
): boolean {
  if (rect.width <= 0 && rect.height <= 0) {
    return false;
  }
  let pMinX = Number.POSITIVE_INFINITY;
  let pMinY = Number.POSITIVE_INFINITY;
  let pMaxX = Number.NEGATIVE_INFINITY;
  let pMaxY = Number.NEGATIVE_INFINITY;
  for (const pt of polygon) {
    if (pt.x < pMinX) pMinX = pt.x;
    if (pt.y < pMinY) pMinY = pt.y;
    if (pt.x > pMaxX) pMaxX = pt.x;
    if (pt.y > pMaxY) pMaxY = pt.y;
  }

  if (
    rect.right < pMinX ||
    rect.left > pMaxX ||
    rect.bottom < pMinY ||
    rect.top > pMaxY
  ) {
    return false;
  }

  if (polygon.length < 3 || (pMaxX - pMinX < 2 && pMaxY - pMinY < 2)) {
    return true;
  }

  for (const pt of polygon) {
    if (
      pt.x >= rect.left &&
      pt.x <= rect.right &&
      pt.y >= rect.top &&
      pt.y <= rect.bottom
    ) {
      return true;
    }
  }

  const corners: Array<[number, number]> = [
    [(rect.left + rect.right) * 0.5, (rect.top + rect.bottom) * 0.5],
    [rect.left, rect.top],
    [rect.right, rect.top],
    [rect.right, rect.bottom],
    [rect.left, rect.bottom],
  ];
  for (const [cx, cy] of corners) {
    if (pointInPolygon(cx, cy, polygon)) {
      return true;
    }
  }

  const rectEdges: Array<[number, number, number, number]> = [
    [rect.left, rect.top, rect.right, rect.top],
    [rect.right, rect.top, rect.right, rect.bottom],
    [rect.right, rect.bottom, rect.left, rect.bottom],
    [rect.left, rect.bottom, rect.left, rect.top],
  ];
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[j];
    const b = polygon[i];
    if (!a || !b) {
      continue;
    }
    for (const [rx1, ry1, rx2, ry2] of rectEdges) {
      if (segmentsIntersect(a.x, a.y, b.x, b.y, rx1, ry1, rx2, ry2)) {
        return true;
      }
    }
  }
  return false;
}

function findInkWordsAtPoint(
  root: HTMLElement,
  clientX: number,
  clientY: number,
  radius = 10,
): string[] {
  const hitIds = new Set<string>();
  const elements = root.querySelectorAll<Element>('[data-ink-word-id]');
  for (const el of elements) {
    const id = el.getAttribute('data-ink-word-id');
    if (!id) {
      continue;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 && rect.height <= 0) {
      continue;
    }
    if (
      clientX >= rect.left - radius &&
      clientX <= rect.right + radius &&
      clientY >= rect.top - radius &&
      clientY <= rect.bottom + radius
    ) {
      hitIds.add(id);
    }
  }
  if (typeof document.elementsFromPoint === 'function') {
    const stack = document.elementsFromPoint(clientX, clientY);
    for (const item of stack) {
      const target = item.closest('[data-ink-word-id]');
      const id = target?.getAttribute('data-ink-word-id');
      if (id && root.contains(target)) {
        hitIds.add(id);
      }
    }
  }
  return [...hitIds];
}

function getPageHoverColor(mode: EffectivePenMode): string {
  switch (mode) {
    case 'erase':
      return 'var(--mode-erase)';
    case 'lasso':
      return 'var(--accent)';
    case 'draw':
      return 'var(--mode-draw)';
    case 'write':
      return 'var(--ink-white)';
  }
}

const CHECKPOINT_NOTICE_MS = 2500;
const PAGE_SHEET_WIDTH_PX = 760;

export function RegisterPage() {
  const activePage = usePageStore((state) => state.activePage);
  const saveStatus = usePageStore((state) => state.saveStatus);
  const saveError = usePageStore((state) => state.saveError);
  const zoom = usePageStore((state) => state.zoom);
  const dbStatus = usePageStore((state) => state.dbStatus);
  const checkpointNotice = usePageStore((state) => state.checkpointNotice);
  const updateDocJson = usePageStore((state) => state.updateDocJson);
  const dismissCheckpointNotice = usePageStore(
    (state) => state.dismissCheckpointNotice,
  );
  const clearSaveError = usePageStore((state) => state.clearSaveError);
  useEffect(() => {
    if (checkpointNotice === null) {
      return;
    }
    const timer = window.setTimeout(
      dismissCheckpointNotice,
      CHECKPOINT_NOTICE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [checkpointNotice, dismissCheckpointNotice]);
  const zoomReset = usePageStore((state) => state.zoomReset);
  const restoreBackup = usePageStore((state) => state.restoreBackup);

  const notebooks = useTreeStore((state) => state.notebooks);
  const setNotebookRuleSpacing = useTreeStore(
    (state) => state.setNotebookRuleSpacing,
  );

  const mode = useModeStore((state) => state.mode);
  const penNotDetectedBanner = useModeStore(
    (state) => state.penNotDetectedBanner,
  );
  const dismissPenNotDetectedBanner = useModeStore(
    (state) => state.dismissPenNotDetectedBanner,
  );
  const gpuWarningBanner = useModeStore((state) => state.gpuWarningBanner);
  const gpuWarningReason = useModeStore((state) => state.gpuInfo.warningReason);
  const dismissGpuWarningBanner = useModeStore(
    (state) => state.dismissGpuWarningBanner,
  );

  const calibration = useSettingsStore((state) => state.calibration);
  const calibrationBannerDismissed = useSettingsStore(
    (state) => state.calibrationBannerDismissed,
  );
  const setCalibrationModalOpen = useSettingsStore(
    (state) => state.setCalibrationModalOpen,
  );
  const dismissCalibrationBanner = useSettingsStore(
    (state) => state.dismissCalibrationBanner,
  );

  const setActiveEditor = useEditorUiStore((state) => state.setActiveEditor);
  const chordState = useEditorUiStore((state) => state.chordState);
  const highlightedBlockId = useEditorUiStore(
    (state) => state.highlightedBlockId,
  );
  const setHighlightedBlockId = useEditorUiStore(
    (state) => state.setHighlightedBlockId,
  );

  const [backlinks, setBacklinks] = useState<BacklinkSummary[]>([]);
  const backlinkPenRef = useRef(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const lassoSvgRef = useRef<SVGSVGElement | null>(null);
  const lassoPolygonRef = useRef<SVGPolygonElement | null>(null);
  const pageHoverDotRef = useRef<HTMLDivElement | null>(null);
  const lassoScreenPointsRef = useRef<Array<{ x: number; y: number }>>([]);
  const erasedThisGestureRef = useRef<Set<string>>(new Set());

  const activeNotebook = useMemo(() => {
    if (!activePage) {
      return null;
    }
    return (
      notebooks.find((nb) =>
        nb.sections.some((sec) => sec.id === activePage.sectionId),
      ) ?? null
    );
  }, [activePage, notebooks]);

  const ruleStyle = useLayoutStore((state) =>
    activePage ? (state.pageRules[activePage.id] ?? 'wide') : 'wide',
  );
  const ruleSpacing = ruleSpacingForStyle(
    ruleStyle,
    activeNotebook?.ruleSpacing ?? 28,
  );
  const ruleSpacingRef = useRef(ruleSpacing);
  ruleSpacingRef.current = ruleSpacing;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  useEffect(() => {
    registerSketchContextProviders(
      () => useEditorUiStore.getState().activeEditor,
      () => ruleSpacingRef.current,
    );
    setActivePagePanHandler((dx, dy) => {
      const vp = viewportRef.current;
      if (!vp) {
        return;
      }
      vp.scrollLeft += dx;
      vp.scrollTop += dy;
    });

    const eraseAtPoint = (clientX: number, clientY: number) => {
      const root = viewportRef.current;
      const editor = useEditorUiStore.getState().activeEditor;
      if (!root || !editor) {
        return;
      }
      const hits = findInkWordsAtPoint(root, clientX, clientY, 10).filter(
        (id) => !erasedThisGestureRef.current.has(id),
      );
      if (hits.length > 0) {
        for (const id of hits) {
          erasedThisGestureRef.current.add(id);
        }
        deleteInkWordsByIds(editor, hits);
      }
      void eraseSketchAtPoint(editor, clientX, clientY, zoomRef.current);
    };

    const updateLassoVisual = () => {
      const svg = lassoSvgRef.current;
      const poly = lassoPolygonRef.current;
      const root = viewportRef.current;
      if (!svg || !poly || !root) {
        return;
      }
      const rect = root.getBoundingClientRect();
      const pts = lassoScreenPointsRef.current;
      if (pts.length === 0) {
        svg.style.display = 'none';
        poly.setAttribute('points', '');
        return;
      }
      svg.style.display = 'block';
      const attr = pts
        .map(
          (p) =>
            `${(p.x - rect.left).toFixed(1)},${(p.y - rect.top).toFixed(1)}`,
        )
        .join(' ');
      poly.setAttribute('points', attr);
    };

    const handler: StripSurfaceHandler = {
      onHover: (clientX, clientY, effectiveMode) => {
        const dot = pageHoverDotRef.current;
        const root = viewportRef.current;
        if (!dot || !root) {
          return;
        }
        if (effectiveMode === 'write') {
          dot.style.opacity = '0';
          return;
        }
        const rect = root.getBoundingClientRect();
        const x = clientX - rect.left;
        const y = clientY - rect.top;
        dot.style.opacity = '0.6';
        dot.style.backgroundColor = getPageHoverColor(effectiveMode);
        dot.style.transform = `translate3d(${x - 3}px, ${y - 3}px, 0)`;
      },
      onHoverLeave: () => {
        if (pageHoverDotRef.current) {
          pageHoverDotRef.current.style.opacity = '0';
        }
      },
      onEraseStart: (clientX, clientY) => {
        erasedThisGestureRef.current.clear();
        eraseAtPoint(clientX, clientY);
      },
      onEraseMove: (clientX, clientY) => {
        eraseAtPoint(clientX, clientY);
      },
      onEraseEnd: () => {
        erasedThisGestureRef.current.clear();
      },
      onLassoStart: (clientX, clientY) => {
        lassoScreenPointsRef.current = [{ x: clientX, y: clientY }];
        updateLassoVisual();
      },
      onLassoMove: (clientX, clientY) => {
        const pts = lassoScreenPointsRef.current;
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(clientX - last.x, clientY - last.y) >= 2) {
          pts.push({ x: clientX, y: clientY });
          updateLassoVisual();
        }
      },
      onLassoEnd: () => {
        const root = viewportRef.current;
        const editor = useEditorUiStore.getState().activeEditor;
        const polygon = [...lassoScreenPointsRef.current];
        lassoScreenPointsRef.current = [];
        updateLassoVisual();
        if (!root || !editor || polygon.length < 2) {
          return;
        }
        const matchedIds: string[] = [];
        const elements = root.querySelectorAll<Element>('[data-ink-word-id]');
        for (const el of elements) {
          const id = el.getAttribute('data-ink-word-id');
          if (!id) {
            continue;
          }
          const rect = el.getBoundingClientRect();
          if (rectOverlapsLasso(rect, polygon)) {
            matchedIds.push(id);
          }
        }
        if (matchedIds.length > 0) {
          selectInkWordsByIds(editor, matchedIds);
        }
      },
    };

    setActivePageSurface(handler);
    return () => {
      setActivePageSurface(null);
      setActivePagePanHandler(null);
    };
  }, []);

  const activePageId = activePage?.id ?? null;
  const activePageRev = activePage?.rev ?? 0;
  const hasActivePage = activePageId !== null;

  useEffect(() => {
    const bodyEl = bodyRef.current;
    if (!hasActivePage || !bodyEl) {
      return;
    }
    let lastPointerWasPen = false;

    const handlePointerDown = (event: PointerEvent) => {
      lastPointerWasPen = event.pointerType === 'pen';
    };

    const handleClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }
      const linkEl = target.closest(
        'a[data-sumi-page-link="true"], a.sumi-page-link',
      );
      if (!linkEl) {
        return;
      }
      event.preventDefault();
      const clickPointerType =
        'pointerType' in event
          ? String(
              (event as unknown as { pointerType?: unknown }).pointerType ?? '',
            )
          : '';
      if (lastPointerWasPen || clickPointerType === 'pen') {
        lastPointerWasPen = false;
        return;
      }
      const rawPageId = linkEl.getAttribute('data-page-id') ?? '';
      const targetPageId =
        rawPageId.trim().length > 0
          ? rawPageId.trim()
          : extractPageIdFromLinkHref(linkEl.getAttribute('href'));
      if (targetPageId.length > 0) {
        void usePageStore.getState().openPage(targetPageId);
      }
    };

    bodyEl.addEventListener('pointerdown', handlePointerDown, true);
    bodyEl.addEventListener('click', handleClick);
    return () => {
      bodyEl.removeEventListener('pointerdown', handlePointerDown, true);
      bodyEl.removeEventListener('click', handleClick);
    };
  }, [hasActivePage]);

  useEffect(() => {
    if (!activePageId) {
      setBacklinks([]);
      return;
    }
    let active = true;
    void activePageRev;
    void listBacklinks(activePageId)
      .then((items) => {
        if (active && usePageStore.getState().activePage?.id === activePageId) {
          setBacklinks(items);
        }
      })
      .catch(() => {
        if (active) {
          setBacklinks([]);
        }
      });
    return () => {
      active = false;
    };
  }, [activePageId, activePageRev]);

  useEffect(() => {
    if (!highlightedBlockId || !hasActivePage || !bodyRef.current) {
      return;
    }
    const targetEl = bodyRef.current.querySelector<HTMLElement>(
      `[data-block-id="${highlightedBlockId}"]`,
    );
    if (!targetEl) {
      return;
    }
    targetEl.setAttribute('data-sumi-block-highlight', 'true');
    scrollElementIntoViewSafe(targetEl);
    const timer = window.setTimeout(() => {
      targetEl.removeAttribute('data-sumi-block-highlight');
      setHighlightedBlockId(null);
    }, 1600);
    return () => {
      targetEl.removeAttribute('data-sumi-block-highlight');
      window.clearTimeout(timer);
    };
  }, [highlightedBlockId, hasActivePage, setHighlightedBlockId]);

  const hasIntegrityWarning = dbStatus !== null && !dbStatus.integrityOk;
  const showCalibrationBanner =
    activePage !== null &&
    calibration.samples === 0 &&
    !calibrationBannerDismissed;

  return (
    <div
      data-mode={mode}
      className="relative flex flex-col h-full min-h-0 bg-[var(--bg-app)]"
    >
      {(hasIntegrityWarning ||
        (saveStatus === 'error' && saveError !== null) ||
        checkpointNotice !== null ||
        penNotDetectedBanner ||
        (gpuWarningBanner && gpuWarningReason !== null) ||
        showCalibrationBanner) && (
        <div className="shrink-0 flex flex-col border-b border-[var(--line)]">
          {hasIntegrityWarning && (
            <div
              data-testid="db-integrity-banner"
              className="h-[32px] px-4 flex items-center justify-between gap-3 bg-[var(--bg-raised)] text-[12px] text-[var(--mode-draw)] border-b border-[var(--line)] last:border-b-0"
            >
              <span className="truncate">
                Database integrity check failed on {dbStatus.dbPath}.
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="restore-backup-btn"
                  onClick={() => void restoreBackup()}
                  className="px-2 py-0.5 rounded-[6px] border border-[var(--mode-draw)] text-[var(--mode-draw)] hover:bg-[var(--bg-app)]"
                >
                  Restore latest backup
                </button>
              </div>
            </div>
          )}

          {saveStatus === 'error' && saveError !== null && (
            <div
              data-testid="save-error-banner"
              className="h-[32px] px-4 flex items-center justify-between gap-3 bg-[var(--bg-raised)] text-[12px] text-[var(--mode-draw)] border-b border-[var(--line)] last:border-b-0"
            >
              <span className="truncate">{saveError}</span>
              <button
                type="button"
                onClick={clearSaveError}
                className="px-2 py-0.5 rounded-[6px] border border-[var(--line)] text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                Dismiss
              </button>
            </div>
          )}

          {checkpointNotice !== null && (
            <div
              data-testid="checkpoint-banner"
              className="h-[32px] px-4 flex items-center justify-between gap-3 bg-[var(--bg-raised)] text-[12px] text-[var(--accent)] border-b border-[var(--line)] last:border-b-0"
            >
              <span className="truncate">{checkpointNotice}</span>
              <button
                type="button"
                onClick={dismissCheckpointNotice}
                className="px-2 py-0.5 rounded-[6px] border border-[var(--line)] text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                Dismiss
              </button>
            </div>
          )}

          {gpuWarningBanner && gpuWarningReason !== null && (
            <div
              data-testid="gpu-warning-banner"
              className="h-[32px] px-4 flex items-center justify-between gap-3 bg-[var(--bg-raised)] text-[12px] text-[var(--mode-draw)] border-b border-[var(--line)] last:border-b-0"
            >
              <span className="truncate">{gpuWarningReason}</span>
              <button
                type="button"
                onClick={dismissGpuWarningBanner}
                className="px-2 py-0.5 rounded-[6px] border border-[var(--line)] text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                Dismiss
              </button>
            </div>
          )}

          {penNotDetectedBanner && (
            <div
              data-testid="pen-not-detected-banner"
              className="h-[32px] px-4 flex items-center justify-between gap-3 bg-[var(--bg-raised)] text-[12px] text-[var(--mode-draw)] border-b border-[var(--line)] last:border-b-0"
            >
              <span className="truncate">
                Pen is not detected as a pen — mouse pointer pressed inside the
                writing strip.
              </span>
              <button
                type="button"
                onClick={dismissPenNotDetectedBanner}
                className="px-2 py-0.5 rounded-[6px] border border-[var(--line)] text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                Dismiss
              </button>
            </div>
          )}

          {showCalibrationBanner && (
            <div
              data-testid="calibration-banner"
              className="h-[32px] px-4 flex items-center justify-between gap-3 bg-[var(--bg-raised)] text-[12px] text-[var(--accent)] border-b border-[var(--line)] last:border-b-0"
            >
              <span className="truncate">
                Calibrate handwriting with 3 quick lines for steady sizing and
                word spacing.
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="open-calibration-btn"
                  onClick={() => setCalibrationModalOpen(true)}
                  className="px-2 py-0.5 rounded-[6px] border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--bg-app)]"
                >
                  Calibrate
                </button>
                <button
                  type="button"
                  data-testid="dismiss-calibration-banner-btn"
                  onClick={() => void dismissCalibrationBanner()}
                  className="px-2 py-0.5 rounded-[6px] border border-[var(--line)] text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <div
        data-testid="page-toolbar"
        className="h-[44px] shrink-0 px-4 flex items-center justify-end gap-2.5 text-[12px] text-[var(--text-muted)] bg-[var(--bg-app)]"
      >
        {activePage !== null && activeNotebook !== null && (
          <label className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
            <span className="text-[var(--text-faint)]">Rule</span>
            <select
              data-testid="rule-spacing-select"
              aria-label="Notebook rule spacing"
              value={activeNotebook.ruleSpacing}
              onChange={(event) => {
                const next = Number(event.target.value);
                if (Number.isFinite(next)) {
                  void setNotebookRuleSpacing(activeNotebook.id, next);
                }
              }}
              className="h-[28px] px-2 rounded-[6px] border border-[var(--line-strong)] bg-[var(--bg-raised)] text-[12px] whitespace-nowrap shrink-0 tabular-nums text-[var(--text-muted)] hover:text-[var(--text)] transition-colors duration-[140ms] cursor-pointer"
            >
              {RULE_SPACING_OPTIONS.map((spacing) => (
                <option key={spacing} value={spacing}>
                  {spacing} px
                </option>
              ))}
            </select>
          </label>
        )}
        <SavedIndicator />
        {activePage !== null && (
          <button
            type="button"
            data-testid="zoom-indicator"
            onClick={zoomReset}
            title="Reset zoom (Ctrl+0)"
            style={{ fontFamily: 'var(--font-code)' }}
            className="h-[28px] px-2 rounded-[6px] border border-[var(--line-strong)] bg-[var(--bg-raised)] text-[11px] tabular-nums text-[var(--text-muted)] hover:text-[var(--text)] transition-[color,transform] duration-[140ms] active:scale-[0.97] cursor-pointer"
          >
            {Math.round(zoom * 100)}%
          </button>
        )}
        <PenBar />
        <button
          type="button"
          aria-label="Search"
          data-testid="toolbar-search-btn"
          onClick={() => useEditorUiStore.getState().setSearchModalOpen(true)}
          className="w-[28px] h-[28px] flex items-center justify-center rounded-[6px] bg-transparent border-0 text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--bg-hover)] transition-[color,background-color,transform] duration-[140ms] active:scale-[0.97] cursor-pointer"
        >
          <SearchIcon size={14} />
        </button>
        <button
          type="button"
          aria-label="Full page"
          data-testid="toolbar-fullpage-btn"
          onClick={() => useModeStore.getState().toggleFullPage()}
          className="w-[28px] h-[28px] flex items-center justify-center rounded-[6px] bg-transparent border-0 text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--bg-hover)] transition-[color,background-color,transform] duration-[140ms] active:scale-[0.97] cursor-pointer"
        >
          <ExpandIcon size={14} />
        </button>
      </div>

      <div className="relative flex-1 min-h-0 flex flex-col">
        {activePage !== null && <FindOnPageBar />}
        <div
          ref={viewportRef}
          data-testid="register-scroll-viewport"
          style={{ touchAction: 'auto' }}
          className="relative flex-1 min-h-0 overflow-auto py-4 px-6"
        >
          <svg
            ref={lassoSvgRef}
            data-testid="page-lasso-overlay"
            aria-hidden="true"
            style={{ display: 'none' }}
            className="pointer-events-none fixed-overlay absolute inset-0 z-30 w-full h-full"
          >
            <polygon
              ref={lassoPolygonRef}
              data-testid="page-lasso-polygon"
              points=""
              fill="var(--selection)"
              stroke="var(--accent)"
              strokeWidth="1"
              strokeDasharray="4 3"
            />
          </svg>

          <div
            ref={pageHoverDotRef}
            data-testid="page-hover-dot"
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 z-30 w-[6px] h-[6px] rounded-full opacity-0"
            style={{
              backgroundColor: 'var(--mode-erase)',
              willChange: 'transform',
            }}
          />

          {activePage === null ? (
            <div className="mt-24 mx-auto flex flex-col items-center">
              <div
                data-testid="empty-page-state"
                className="text-[14px] text-[var(--text-muted)] text-center"
              >
                Press Ctrl+N for a new page, or Ctrl+Shift+N for a template.
              </div>
              <EmptyStatePanel />
            </div>
          ) : (
            <article
              data-testid="register-page-sheet"
              data-zoom={zoom.toFixed(2)}
              data-rule-spacing={String(ruleSpacing)}
              data-rule-style={ruleStyle}
              style={
                {
                  width: `${PAGE_SHEET_WIDTH_PX}px`,
                  transform: zoom === 1 ? undefined : `scale(${zoom})`,
                  transformOrigin: 'top center',
                  '--rule-spacing': `${ruleSpacing}px`,
                } as React.CSSProperties
              }
              className="relative mx-auto bg-[var(--bg-page)] border border-[var(--line)] rounded-[4px] pl-[84px] pr-[36px] pt-6 pb-10"
            >
              <div
                data-testid="register-margin-line"
                aria-hidden="true"
                className="pointer-events-none absolute top-0 bottom-0 left-[60px] w-px bg-[var(--margin)]"
              />

              <PageHeader />

              <div
                ref={bodyRef}
                data-testid="register-ruled-body"
                style={{ backgroundImage: RULE_BACKGROUNDS[ruleStyle] }}
                className="relative w-full"
              >
                <SumiEditor
                  key={activePage.id}
                  pageId={activePage.id}
                  docJson={activePage.docJson}
                  onDocChange={updateDocJson}
                  onEditorReady={setActiveEditor}
                />
                <ParagraphAnchoredOverlays
                  docJson={activePage.docJson}
                  zoom={zoom}
                  bodyRef={bodyRef}
                />
              </div>

              <EmptyStatePanel />

              <section
                data-testid="page-backlinks-footer"
                aria-label="Backlinks"
                className="mt-8 pt-4 border-t border-[var(--line)] flex flex-col gap-2"
              >
                <span className="text-[12px] text-[var(--text-muted)]">
                  Backlinks
                  {backlinks.length > 0 ? ` (${backlinks.length})` : ''}
                </span>
                {backlinks.length === 0 ? (
                  <span
                    data-testid="page-backlinks-empty"
                    className="text-[12px] text-[var(--text-faint)]"
                  >
                    No pages link here yet.
                  </span>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {backlinks.map((link) => (
                      <button
                        key={link.pageId}
                        type="button"
                        data-testid={`backlink-item-${link.pageId}`}
                        onPointerDown={(event) => {
                          backlinkPenRef.current = event.pointerType === 'pen';
                        }}
                        onClick={(event) => {
                          const pointerType =
                            'pointerType' in event.nativeEvent
                              ? String(
                                  (
                                    event.nativeEvent as unknown as {
                                      pointerType?: unknown;
                                    }
                                  ).pointerType ?? '',
                                )
                              : '';
                          if (backlinkPenRef.current || pointerType === 'pen') {
                            backlinkPenRef.current = false;
                            return;
                          }
                          void usePageStore.getState().openPage(link.pageId);
                        }}
                        className="px-2.5 py-1 rounded-[6px] border border-[var(--line-strong)] bg-[var(--bg-raised)] text-[12px] text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-[color,border-color,transform] duration-[140ms] active:scale-[0.98] cursor-pointer flex items-center gap-1.5"
                      >
                        <span className="truncate">
                          {link.title || 'Untitled'}
                        </span>
                        <span className="text-[11px] text-[var(--text-faint)]">
                          {link.notebookName} · {link.sectionName}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </article>
          )}
        </div>

        {activePage !== null && mode === 'draw' && (
          <FreeDrawOverlay
            pageId={activePage.id}
            ruleSpacing={ruleSpacing}
            zoom={zoom}
          />
        )}
      </div>

      {activePage !== null && mode !== 'draw' && (
        <WritingStrip pageId={activePage.id} ruleSpacing={ruleSpacing} />
      )}

      {chordState !== null && (
        <div
          data-testid="chord-indicator-pill"
          style={{
            fontFamily: 'var(--font-code)',
            boxShadow: 'var(--shadow-elevated)',
          }}
          className="fixed bottom-4 right-4 z-40 px-3 py-1.5 rounded-[6px] border border-[var(--accent)] bg-[var(--bg-raised)] text-[12px] text-[var(--text)]"
        >
          {chordState} → K Key · C Complexity · E Edge · M Mistake · N Note ·
          Esc Cancel
        </div>
      )}
    </div>
  );
}
