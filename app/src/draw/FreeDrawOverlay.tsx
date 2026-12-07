import { useEffect, useRef, useState } from 'react';
import { InkRenderer } from '../gpu/inkRenderer';
import {
  type StripSurfaceHandler,
  setActiveDrawSurface,
} from '../input/stripSurfaceBridge';
import type { DetectedShapePayload, ShapeKindName } from '../ipc/types';
import { useEditorUiStore } from '../stores/editorUiStore';
import { useInkStore } from '../stores/inkStore';
import { type EffectivePenMode, useModeStore } from '../stores/modeStore';
import { useSettingsStore } from '../stores/settingsStore';
import { type InkColor, useSizeStore } from '../stores/sizeStore';
import { detectShape, warmupInkEngine } from '../strip/inkEngine';
import {
  commitFreeDrawStroke,
  eraseSketchAtPoint,
  getActiveLassoViewportBounds,
  lassoSelectSketchInPolygon,
  moveLassoedStrokes,
  type ResolvedDrawTarget,
  resolveDrawTargetAtPoint,
} from './sketchActions';

export interface FreeDrawOverlayProps {
  pageId: string;
  ruleSpacing: number;
  zoom: number;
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

function getDrawHoverColor(mode: EffectivePenMode): string {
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

export function FreeDrawOverlay({
  pageId,
  ruleSpacing,
  zoom,
}: FreeDrawOverlayProps) {
  const level = useSizeStore((state) => state.level);
  const color = useSizeStore((state) => state.color);
  const strokeWidths = useSettingsStore((state) => state.strokeWidths);
  const setGpuInfo = useModeStore((state) => state.setGpuInfo);
  const setMode = useModeStore((state) => state.setMode);

  const [snappedKind, setSnappedKind] = useState<ShapeKindName | null>(null);

  const overlayRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hoverDotRef = useRef<HTMLDivElement | null>(null);
  const lassoSvgRef = useRef<SVGSVGElement | null>(null);
  const lassoPolygonRef = useRef<SVGPolygonElement | null>(null);
  const rendererRef = useRef<InkRenderer | null>(null);

  const overlayRectRef = useRef<{
    left: number;
    top: number;
    width: number;
    height: number;
  }>({
    left: 0,
    top: 0,
    width: 640,
    height: 480,
  });

  const activePointsRef = useRef<Float32Array>(new Float32Array(4096 * 3));
  const activePointCountRef = useRef(0);
  const hasActiveStrokeRef = useRef(false);
  const strokeOriginTimeRef = useRef<number | null>(null);
  const targetRef = useRef<ResolvedDrawTarget | null>(null);

  const holdAnchorXRef = useRef(0);
  const holdAnchorYRef = useRef(0);
  const holdStartMsRef = useRef(0);
  const shapeTimerRef = useRef<number | null>(null);
  const shapeGenerationRef = useRef(0);
  const shiftHeldRef = useRef(false);
  const snappedShapeRef = useRef<DetectedShapePayload | null>(null);
  const shapeDetectPromiseRef = useRef<Promise<void> | null>(null);

  const lassoPointsRef = useRef<Array<{ x: number; y: number }>>([]);
  const draggingLassoRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragStartYRef = useRef(0);
  const dragLastXRef = useRef(0);
  const dragLastYRef = useRef(0);
  const lastEraseXRef = useRef(Number.NaN);
  const lastEraseYRef = useRef(Number.NaN);
  const commitChainRef = useRef<Promise<void>>(Promise.resolve());

  const pageIdRef = useRef(pageId);
  pageIdRef.current = pageId;
  const ruleSpacingRef = useRef(ruleSpacing);
  ruleSpacingRef.current = ruleSpacing;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) {
      return;
    }
    renderer.setStrokeWidth(strokeWidths[level]);
    renderer.setStrokeColorRgba(INK_COLOR_RGBA[color]);
  }, [level, color, strokeWidths]);

  useEffect(() => {
    const overlayEl = overlayRef.current;
    const canvas = canvasRef.current;
    if (!overlayEl || !canvas) {
      return;
    }

    const refreshRect = () => {
      const rect = overlayEl.getBoundingClientRect();
      overlayRectRef.current.left = rect.left;
      overlayRectRef.current.top = rect.top;
      overlayRectRef.current.width =
        rect.width > 0 ? rect.width : overlayEl.clientWidth || 640;
      overlayRectRef.current.height =
        rect.height > 0 ? rect.height : overlayEl.clientHeight || 480;
    };

    refreshRect();
    void warmupInkEngine();

    const sizeState = useSizeStore.getState();
    const initialWidth =
      useSettingsStore.getState().strokeWidths[sizeState.level];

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
    resizeObserver?.observe(overlayEl);

    window.addEventListener('resize', refreshRect);
    window.addEventListener('scroll', refreshRect, true);

    const clearShapeTimer = () => {
      if (shapeTimerRef.current !== null) {
        window.clearTimeout(shapeTimerRef.current);
        shapeTimerRef.current = null;
      }
    };

    const pushActivePoint = (
      clientX: number,
      clientY: number,
      relT: number,
    ) => {
      const count = activePointCountRef.current;
      const needed = (count + 1) * 3;
      if (needed > activePointsRef.current.length) {
        let nextCap = activePointsRef.current.length;
        while (nextCap < needed) {
          nextCap *= 2;
        }
        const grown = new Float32Array(nextCap);
        grown.set(activePointsRef.current.subarray(0, count * 3));
        activePointsRef.current = grown;
      }
      const base = count * 3;
      activePointsRef.current[base] = clientX;
      activePointsRef.current[base + 1] = clientY;
      activePointsRef.current[base + 2] = relT;
      activePointCountRef.current = count + 1;
    };

    const armShapeTimer = () => {
      clearShapeTimer();
      if (shiftHeldRef.current || !hasActiveStrokeRef.current) {
        return;
      }
      const gen = shapeGenerationRef.current;
      shapeTimerRef.current = window.setTimeout(() => {
        shapeTimerRef.current = null;
        if (
          !hasActiveStrokeRef.current ||
          shiftHeldRef.current ||
          gen !== shapeGenerationRef.current
        ) {
          return;
        }
        const count = activePointCountRef.current;
        if (count < 2) {
          return;
        }
        const holdMs = Math.max(
          400,
          performance.now() - holdStartMsRef.current,
        );
        const snapshot = activePointsRef.current.slice(0, count * 3);
        const promise = detectShape(snapshot, holdMs)
          .then((detected) => {
            if (
              shiftHeldRef.current ||
              gen !== shapeGenerationRef.current ||
              !detected
            ) {
              return;
            }
            snappedShapeRef.current = detected;
            if (!hasActiveStrokeRef.current) {
              return;
            }
            setSnappedKind(detected.kind);
            const activeRenderer = rendererRef.current;
            if (activeRenderer) {
              activeRenderer.clear();
              const pts = detected.points;
              const ptCount = Math.floor(pts.length / 3);
              if (ptCount > 0) {
                const left = overlayRectRef.current.left;
                const top = overlayRectRef.current.top;
                activeRenderer.beginStroke(
                  (pts[0] ?? 0) - left,
                  (pts[1] ?? 0) - top,
                  0,
                );
                for (let i = 1; i < ptCount; i += 1) {
                  activeRenderer.appendPoint(
                    (pts[i * 3] ?? 0) - left,
                    (pts[i * 3 + 1] ?? 0) - top,
                    pts[i * 3 + 2] ?? 0,
                  );
                }
              }
            }
          })
          .catch(() => undefined);
        shapeDetectPromiseRef.current = promise;
      }, 400);
    };

    const updateLassoVisual = () => {
      const svg = lassoSvgRef.current;
      const poly = lassoPolygonRef.current;
      if (!svg || !poly) {
        return;
      }
      const pts = lassoPointsRef.current;
      if (pts.length === 0) {
        svg.style.display = 'none';
        poly.setAttribute('points', '');
        return;
      }
      svg.style.display = 'block';
      const left = overlayRectRef.current.left;
      const top = overlayRectRef.current.top;
      const attr = pts
        .map((p) => `${(p.x - left).toFixed(1)},${(p.y - top).toFixed(1)}`)
        .join(' ');
      poly.setAttribute('points', attr);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Shift') {
        shiftHeldRef.current = true;
        clearShapeTimer();
        shapeGenerationRef.current += 1;
        snappedShapeRef.current = null;
      }
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'Shift') {
        shiftHeldRef.current = false;
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);

    const handler: StripSurfaceHandler = {
      onModifiers: (shiftKey) => {
        if (shiftHeldRef.current !== shiftKey) {
          shiftHeldRef.current = shiftKey;
          if (shiftKey) {
            clearShapeTimer();
            shapeGenerationRef.current += 1;
            snappedShapeRef.current = null;
          }
        }
      },
      onHover: (clientX, clientY, effectiveMode) => {
        const dot = hoverDotRef.current;
        if (!dot) {
          return;
        }
        const x = clientX - overlayRectRef.current.left;
        const y = clientY - overlayRectRef.current.top;
        dot.style.opacity = '0.6';
        dot.style.backgroundColor = getDrawHoverColor(effectiveMode);
        dot.style.transform = `translate3d(${x - 3}px, ${y - 3}px, 0)`;
      },
      onHoverLeave: () => {
        if (hoverDotRef.current) {
          hoverDotRef.current.style.opacity = '0';
        }
      },
      onStrokeStart: (clientX, clientY, t) => {
        refreshRect();
        if (hoverDotRef.current) {
          hoverDotRef.current.style.opacity = '0';
        }

        const lassoBounds = getActiveLassoViewportBounds(zoomRef.current);
        if (
          lassoBounds !== null &&
          clientX >= lassoBounds.left &&
          clientX <= lassoBounds.right &&
          clientY >= lassoBounds.top &&
          clientY <= lassoBounds.bottom
        ) {
          draggingLassoRef.current = true;
          dragStartXRef.current = clientX;
          dragStartYRef.current = clientY;
          dragLastXRef.current = clientX;
          dragLastYRef.current = clientY;
          return;
        }

        if (useInkStore.getState().lassoedSketchSelection !== null) {
          useInkStore.getState().setLassoedSketchSelection(null);
        }

        const editor = useEditorUiStore.getState().activeEditor;
        if (!editor) {
          return;
        }

        setSnappedKind((prev) => (prev !== null ? null : prev));

        targetRef.current = resolveDrawTargetAtPoint(editor, clientX, clientY);
        strokeOriginTimeRef.current = t;
        activePointCountRef.current = 0;
        hasActiveStrokeRef.current = true;
        snappedShapeRef.current = null;
        shapeDetectPromiseRef.current = null;
        shapeGenerationRef.current += 1;

        holdAnchorXRef.current = clientX;
        holdAnchorYRef.current = clientY;
        holdStartMsRef.current = performance.now();

        pushActivePoint(clientX, clientY, 0);
        const canvasX = clientX - overlayRectRef.current.left;
        const canvasY = clientY - overlayRectRef.current.top;
        renderer.clear();
        renderer.beginStroke(canvasX, canvasY, 0);
        armShapeTimer();
      },
      onStrokeMove: (clientX, clientY, t) => {
        if (draggingLassoRef.current) {
          dragLastXRef.current = clientX;
          dragLastYRef.current = clientY;
          return;
        }
        if (!hasActiveStrokeRef.current) {
          return;
        }
        const origin = strokeOriginTimeRef.current ?? t;
        const relT = Math.max(0, t - origin);
        pushActivePoint(clientX, clientY, relT);
        const canvasX = clientX - overlayRectRef.current.left;
        const canvasY = clientY - overlayRectRef.current.top;
        renderer.appendPoint(canvasX, canvasY, relT);

        const dx = clientX - holdAnchorXRef.current;
        const dy = clientY - holdAnchorYRef.current;
        if (dx * dx + dy * dy >= 4) {
          holdAnchorXRef.current = clientX;
          holdAnchorYRef.current = clientY;
          holdStartMsRef.current = performance.now();
          shapeGenerationRef.current += 1;
          snappedShapeRef.current = null;
          armShapeTimer();
        }
      },
      onStrokePredicted: (predicted) => {
        if (draggingLassoRef.current) {
          return;
        }
        renderer.setPredictedFromPointerEvents(
          predicted,
          overlayRectRef.current.left,
          overlayRectRef.current.top,
        );
      },
      onStrokeEnd: () => {
        if (draggingLassoRef.current) {
          draggingLassoRef.current = false;
          const safeZoom = zoomRef.current > 0 ? zoomRef.current : 1;
          const dx = (dragLastXRef.current - dragStartXRef.current) / safeZoom;
          const dy = (dragLastYRef.current - dragStartYRef.current) / safeZoom;
          const editor = useEditorUiStore.getState().activeEditor;
          if (editor && (Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5)) {
            commitChainRef.current = commitChainRef.current.then(async () => {
              await moveLassoedStrokes(editor, dx, dy, ruleSpacingRef.current);
            });
          }
          return;
        }

        clearShapeTimer();
        renderer.endStroke();

        if (!hasActiveStrokeRef.current) {
          return;
        }
        hasActiveStrokeRef.current = false;
        const count = activePointCountRef.current;
        activePointCountRef.current = 0;

        const target = targetRef.current;
        targetRef.current = null;

        if (!target || count === 0) {
          renderer.clear();
          return;
        }

        const rawSnapshot = activePointsRef.current.slice(0, count * 3);
        const inFlightDetect = shapeDetectPromiseRef.current;
        shapeDetectPromiseRef.current = null;

        const sizeStateSnap = useSizeStore.getState();
        const strokeWidthSnap =
          useSettingsStore.getState().strokeWidths[sizeStateSnap.level];
        const colorSnap = sizeStateSnap.color;
        const ruleSnap = ruleSpacingRef.current;
        const zoomSnap = zoomRef.current;
        const pageSnap = pageIdRef.current;

        commitChainRef.current = commitChainRef.current.then(async () => {
          if (inFlightDetect) {
            await inFlightDetect;
          }
          const snapped = snappedShapeRef.current;
          snappedShapeRef.current = null;
          shapeGenerationRef.current += 1;

          renderer.clear();
          if (pageSnap !== pageIdRef.current) {
            return;
          }
          setSnappedKind(snapped ? snapped.kind : null);

          const activeEditor = useEditorUiStore.getState().activeEditor;
          if (!activeEditor) {
            return;
          }
          const finalPoints = snapped
            ? new Float32Array(snapped.points)
            : rawSnapshot;
          await commitFreeDrawStroke(
            activeEditor,
            target,
            finalPoints,
            colorSnap,
            strokeWidthSnap,
            ruleSnap,
            zoomSnap,
          );
        });
      },
      onEraseStart: (clientX, clientY) => {
        refreshRect();
        lastEraseXRef.current = clientX;
        lastEraseYRef.current = clientY;
        const editor = useEditorUiStore.getState().activeEditor;
        if (!editor) {
          return;
        }
        const zoomSnap = zoomRef.current;
        commitChainRef.current = commitChainRef.current.then(async () => {
          await eraseSketchAtPoint(editor, clientX, clientY, zoomSnap);
        });
      },
      onEraseMove: (clientX, clientY) => {
        const dx = clientX - lastEraseXRef.current;
        const dy = clientY - lastEraseYRef.current;
        if (
          Number.isFinite(dx) &&
          Number.isFinite(dy) &&
          dx * dx + dy * dy < 16
        ) {
          return;
        }
        lastEraseXRef.current = clientX;
        lastEraseYRef.current = clientY;
        const editor = useEditorUiStore.getState().activeEditor;
        if (!editor) {
          return;
        }
        const zoomSnap = zoomRef.current;
        commitChainRef.current = commitChainRef.current.then(async () => {
          await eraseSketchAtPoint(editor, clientX, clientY, zoomSnap);
        });
      },
      onEraseEnd: () => {
        lastEraseXRef.current = Number.NaN;
        lastEraseYRef.current = Number.NaN;
      },
      onLassoStart: (clientX, clientY) => {
        refreshRect();
        lassoPointsRef.current = [{ x: clientX, y: clientY }];
        updateLassoVisual();
      },
      onLassoMove: (clientX, clientY) => {
        const pts = lassoPointsRef.current;
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(clientX - last.x, clientY - last.y) >= 2) {
          pts.push({ x: clientX, y: clientY });
          updateLassoVisual();
        }
      },
      onLassoEnd: () => {
        const polygon = [...lassoPointsRef.current];
        lassoPointsRef.current = [];
        updateLassoVisual();
        const editor = useEditorUiStore.getState().activeEditor;
        if (!editor) {
          return;
        }
        const zoomSnap = zoomRef.current;
        commitChainRef.current = commitChainRef.current.then(async () => {
          await lassoSelectSketchInPolygon(editor, polygon, zoomSnap);
        });
      },
    };

    setActiveDrawSurface(handler);

    return () => {
      clearShapeTimer();
      setActiveDrawSurface(null);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', refreshRect);
      window.removeEventListener('scroll', refreshRect, true);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
      renderer.destroy();
      rendererRef.current = null;
    };
  }, [setGpuInfo]);

  return (
    <div
      ref={overlayRef}
      data-testid="freedraw-overlay"
      className="ink-surface pointer-events-none absolute inset-0 z-20 overflow-hidden"
    >
      <canvas
        ref={canvasRef}
        data-testid="freedraw-canvas"
        className="pointer-events-none absolute inset-0 w-full h-full block"
      />

      <svg
        ref={lassoSvgRef}
        data-testid="freedraw-lasso-overlay"
        aria-hidden="true"
        style={{ display: 'none' }}
        className="pointer-events-none absolute inset-0 w-full h-full"
      >
        <polygon
          ref={lassoPolygonRef}
          data-testid="freedraw-lasso-polygon"
          points=""
          fill="var(--selection)"
          stroke="var(--accent)"
          strokeWidth="1"
          strokeDasharray="4 3"
        />
      </svg>

      <div
        ref={hoverDotRef}
        data-testid="freedraw-hover-dot"
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 w-[6px] h-[6px] rounded-full opacity-0"
        style={{
          backgroundColor: 'var(--mode-draw)',
          willChange: 'transform',
        }}
      />

      <div className="absolute top-3 right-4 z-30 flex items-center gap-2">
        {snappedKind !== null && (
          <div
            data-testid="freedraw-snap-badge"
            className="pointer-events-none px-2.5 py-0.5 rounded-[6px] border border-[var(--accent)] bg-[var(--bg-app)] text-[12px] text-[var(--accent)]"
          >
            Snapped: {snappedKind}
          </div>
        )}

        <div
          data-testid="freedraw-badge"
          className="pointer-events-none px-2.5 py-0.5 rounded-[6px] border text-[12px]"
          style={{
            borderColor: 'var(--mode-draw)',
            color: 'var(--mode-draw)',
            backgroundColor: 'var(--bg-app)',
          }}
        >
          Free-draw
        </div>

        <button
          type="button"
          data-testid="freedraw-exit-btn"
          onClick={() => setMode('write')}
          className="pointer-events-auto px-2 py-0.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-app)] text-[12px] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
        >
          Esc to exit
        </button>
      </div>
    </div>
  );
}
