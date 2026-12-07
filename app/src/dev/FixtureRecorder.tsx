import { useEffect, useMemo, useRef, useState } from 'react';
import { InkRenderer } from '../gpu/inkRenderer';
import {
  type StripSurfaceHandler,
  setActiveStripSurface,
} from '../input/stripSurfaceBridge';
import { saveFixtureLine } from '../ipc/client';
import type { FixtureLine, SizeLevelName } from '../ipc/types';
import { useModeStore } from '../stores/modeStore';

const SIZE_LEVELS: readonly SizeLevelName[] = [
  'Small',
  'Body',
  'SubHeading',
  'Heading',
];

const STROKE_WIDTH_BY_LEVEL: Record<SizeLevelName, number> = {
  Small: 1.8,
  Body: 2.4,
  SubHeading: 3.0,
  Heading: 3.6,
};

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

export function buildFixturePayload(
  id: string,
  text: string,
  level: SizeLevelName,
  strokes: readonly (readonly [number, number, number][])[],
): FixtureLine {
  const trimmedId = id.trim();
  return {
    id: trimmedId.length > 0 ? trimmedId : 'line-01',
    text,
    level,
    strokes: strokes.map((stroke) =>
      stroke.map(([x, y, t]) => [
        roundOneDecimal(x),
        roundOneDecimal(y),
        roundOneDecimal(t),
      ]),
    ),
  };
}

export function FixtureRecorder() {
  const setGpuInfo = useModeStore((state) => state.setGpuInfo);
  const penNotDetectedBanner = useModeStore(
    (state) => state.penNotDetectedBanner,
  );
  const dismissPenNotDetectedBanner = useModeStore(
    (state) => state.dismissPenNotDetectedBanner,
  );

  const [fixtureId, setFixtureId] = useState('line-01');
  const [textLabel, setTextLabel] = useState('');
  const [level, setLevel] = useState<SizeLevelName>('Body');
  const [strokes, setStrokes] = useState<[number, number, number][][]>([]);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const stripRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hoverDotRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<InkRenderer | null>(null);
  const stripRectRef = useRef<{ left: number; top: number }>({
    left: 0,
    top: 0,
  });

  const recordedStrokesRef = useRef<[number, number, number][][]>([]);
  const activePointsRef = useRef<[number, number, number][]>([]);
  const lineStartTimeRef = useRef<number | null>(null);
  const initialStrokeWidthRef = useRef<number>(STROKE_WIDTH_BY_LEVEL[level]);

  useEffect(() => {
    const width = STROKE_WIDTH_BY_LEVEL[level];
    initialStrokeWidthRef.current = width;
    rendererRef.current?.setStrokeWidth(width);
  }, [level]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stripEl = stripRef.current;
    if (!canvas || !stripEl) {
      return;
    }

    const refreshRect = () => {
      const rect = stripEl.getBoundingClientRect();
      stripRectRef.current.left = rect.left;
      stripRectRef.current.top = rect.top;
    };

    refreshRect();

    const renderer = new InkRenderer(canvas, {
      strokeWidth: initialStrokeWidthRef.current,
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

    const recordSample = (clientX: number, clientY: number, t: number) => {
      const x = clientX - stripRectRef.current.left;
      const y = clientY - stripRectRef.current.top;
      if (lineStartTimeRef.current === null) {
        lineStartTimeRef.current = t;
      }
      const relativeT = Math.max(0, t - lineStartTimeRef.current);
      activePointsRef.current.push([x, y, relativeT]);
      return { x, y, relativeT };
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
        dot.style.backgroundColor =
          effectiveMode === 'erase'
            ? 'var(--mode-erase)'
            : effectiveMode === 'draw'
              ? 'var(--mode-draw)'
              : 'var(--ink-white)';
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
        activePointsRef.current = [];
        const pt = recordSample(clientX, clientY, t);
        renderer.beginStroke(pt.x, pt.y, pt.relativeT);
      },
      onStrokeMove: (clientX, clientY, t) => {
        const pt = recordSample(clientX, clientY, t);
        renderer.appendPoint(pt.x, pt.y, pt.relativeT);
      },
      onStrokePredicted: (predicted) => {
        renderer.setPredictedFromPointerEvents(
          predicted,
          stripRectRef.current.left,
          stripRectRef.current.top,
        );
      },
      onStrokeEnd: () => {
        renderer.endStroke();
        if (activePointsRef.current.length > 0) {
          recordedStrokesRef.current = [
            ...recordedStrokesRef.current,
            activePointsRef.current,
          ];
          activePointsRef.current = [];
          setStrokes(recordedStrokesRef.current);
          setSaveMessage(null);
        }
      },
    };

    setActiveStripSurface(handler);

    return () => {
      setActiveStripSurface(null);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', refreshRect);
      window.removeEventListener('scroll', refreshRect, true);
      renderer.destroy();
      rendererRef.current = null;
    };
  }, [setGpuInfo]);

  const fixturePayload = useMemo(
    () => buildFixturePayload(fixtureId, textLabel, level, strokes),
    [fixtureId, textLabel, level, strokes],
  );

  const jsonPreview = useMemo(
    () => JSON.stringify(fixturePayload, null, 2),
    [fixturePayload],
  );

  const handleUndoStroke = () => {
    if (recordedStrokesRef.current.length === 0) {
      return;
    }
    recordedStrokesRef.current = recordedStrokesRef.current.slice(0, -1);
    if (recordedStrokesRef.current.length === 0) {
      lineStartTimeRef.current = null;
    }
    rendererRef.current?.undoLastStroke();
    setStrokes(recordedStrokesRef.current);
    setSaveMessage(null);
  };

  const handleClear = () => {
    recordedStrokesRef.current = [];
    activePointsRef.current = [];
    lineStartTimeRef.current = null;
    rendererRef.current?.clear();
    setStrokes([]);
    setSaveMessage(null);
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveMessage(null);
    try {
      const result = await saveFixtureLine(fixturePayload);
      setSaveMessage(
        result.via === 'tauri'
          ? `Saved fixture to ${result.location}`
          : `Downloaded ${result.location}`,
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to save fixture';
      setSaveMessage(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-[var(--bg-app)]">
      <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 flex flex-col items-center">
        <div className="w-full max-w-[760px] flex flex-col gap-3">
          {penNotDetectedBanner && (
            <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-[6px] border border-[var(--mode-draw)] bg-[var(--bg-raised)] text-[12px] text-[var(--mode-draw)]">
              <span>
                Pen is not detected as a pen — use the HS64 pen inside the
                capture strip.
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

          <section className="rounded-[8px] border border-[var(--line)] bg-[var(--bg-page)] px-6 py-5 flex flex-col gap-4">
            <div className="flex items-baseline justify-between border-b border-[var(--rule)] pb-2">
              <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text)] m-0">
                Handwriting Fixture Recorder
              </h1>
              <span className="text-[12px] text-[var(--text-muted)]">
                SYSTEM_DESIGN §13 · {strokes.length} stroke
                {strokes.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="flex flex-col gap-1 text-[12px] text-[var(--text-muted)]">
                <span>Fixture ID</span>
                <input
                  type="text"
                  data-testid="fixture-id-input"
                  value={fixtureId}
                  onChange={(event) => setFixtureId(event.target.value)}
                  className="px-2.5 py-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-code)] text-[13px] text-[var(--text)]"
                />
              </label>

              <label className="flex flex-col gap-1 text-[12px] text-[var(--text-muted)] md:col-span-1">
                <span>Text Label</span>
                <input
                  type="text"
                  data-testid="fixture-text-input"
                  value={textLabel}
                  onChange={(event) => setTextLabel(event.target.value)}
                  placeholder="pivot goes to its final index"
                  className="px-2.5 py-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-code)] text-[13px] text-[var(--text)] placeholder:text-[var(--text-faint)]"
                />
              </label>

              <label className="flex flex-col gap-1 text-[12px] text-[var(--text-muted)]">
                <span>Size Level</span>
                <select
                  data-testid="fixture-level-select"
                  value={level}
                  onChange={(event) =>
                    setLevel(event.target.value as SizeLevelName)
                  }
                  className="px-2.5 py-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-code)] text-[13px] text-[var(--text)]"
                >
                  {SIZE_LEVELS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="fixture-undo-btn"
                  onClick={handleUndoStroke}
                  disabled={strokes.length === 0}
                  className="px-3 py-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] text-[var(--text)] disabled:opacity-40"
                >
                  Undo Stroke
                </button>
                <button
                  type="button"
                  data-testid="fixture-clear-btn"
                  onClick={handleClear}
                  disabled={strokes.length === 0}
                  className="px-3 py-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] text-[var(--text)] disabled:opacity-40"
                >
                  Clear
                </button>
              </div>

              <button
                type="button"
                data-testid="fixture-save-btn"
                onClick={() => void handleSave()}
                disabled={saving}
                className="px-3.5 py-1.5 rounded-[6px] border border-[var(--accent)] bg-[var(--bg-raised)] text-[12px] text-[var(--accent)] hover:bg-[var(--selection)] disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save Fixture'}
              </button>
            </div>

            {saveMessage && (
              <div
                data-testid="fixture-save-status"
                className="px-3 py-1.5 rounded-[6px] border border-[var(--accent)] bg-[var(--bg-raised)] text-[12px] text-[var(--accent)]"
              >
                {saveMessage}
              </div>
            )}

            <div className="flex flex-col gap-1">
              <span className="text-[12px] text-[var(--text-muted)]">
                Fixture JSON Preview
              </span>
              <pre
                data-testid="fixture-json-preview"
                className="m-0 p-3 rounded-[8px] border border-[var(--line)] bg-[var(--bg-code)] text-[12px] leading-[1.55] text-[var(--text)] max-h-[200px] overflow-auto"
                style={{ fontFamily: 'var(--font-code)' }}
              >
                {jsonPreview}
              </pre>
            </div>
          </section>
        </div>
      </div>

      <div
        ref={stripRef}
        data-writing-strip="true"
        className="ink-surface relative h-[33vh] min-h-[220px] w-full border-t border-[var(--line)] bg-[var(--bg-raised)] overflow-hidden"
      >
        <div
          aria-hidden="true"
          className="absolute left-0 right-0 top-[44%] border-t border-dashed border-[var(--rule)] pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute left-0 right-0 top-[70%] h-px bg-[var(--line)] pointer-events-none"
        />

        <canvas
          ref={canvasRef}
          data-testid="fixture-canvas"
          className="ink-surface absolute inset-0 w-full h-full block"
        />

        <div
          ref={hoverDotRef}
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 w-[6px] h-[6px] rounded-full opacity-0"
          style={{
            backgroundColor: 'var(--ink-white)',
            willChange: 'transform',
          }}
        />

        <div className="pointer-events-none absolute top-3 left-4 text-[12px] text-[var(--text-faint)]">
          Capture strip · write one line with the HS64 pen
        </div>

        <div className="pointer-events-none absolute top-3 right-4 px-2.5 py-0.5 rounded-[6px] border border-[var(--ink-white)] bg-[var(--bg-app)] text-[12px] text-[var(--ink-white)]">
          {level} · Capture
        </div>
      </div>
    </div>
  );
}
