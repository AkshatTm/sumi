import { useCallback, useEffect, useRef, useState } from 'react';
import { InkRenderer } from '../gpu/inkRenderer';
import {
  type StripSurfaceHandler,
  setActiveStripSurface,
} from '../input/stripSurfaceBridge';
import type { CalibrationData, LayoutParamsInput } from '../ipc/types';
import { useSettingsStore } from '../stores/settingsStore';
import { normalizeLine } from './inkEngine';

const SAMPLE_SENTENCES = [
  'quick sort splits around pivot',
  'binary search checks middle element',
  'rust owns every heap buffer',
] as const;

export function CalibrationModal() {
  const open = useSettingsStore((state) => state.calibrationModalOpen);
  const calibration = useSettingsStore((state) => state.calibration);
  const strokeWidths = useSettingsStore((state) => state.strokeWidths);
  const updateCalibration = useSettingsStore(
    (state) => state.updateCalibration,
  );
  const setCalibrationModalOpen = useSettingsStore(
    (state) => state.setCalibrationModalOpen,
  );

  const [stepIndex, setStepIndex] = useState(0);
  const [strokeCount, setStrokeCount] = useState(0);
  const [workingCalib, setWorkingCalib] =
    useState<CalibrationData>(calibration);
  const [saving, setSaving] = useState(false);

  const stripRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hoverDotRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<InkRenderer | null>(null);
  const rectRef = useRef<{ left: number; top: number }>({ left: 0, top: 0 });
  const strokesRef = useRef<Float32Array[]>([]);
  const activePtsRef = useRef<number[]>([]);
  const hasActiveRef = useRef(false);
  const originTimeRef = useRef<number | null>(null);
  const workingCalibRef = useRef(workingCalib);
  workingCalibRef.current = workingCalib;
  const stepIndexRef = useRef(stepIndex);
  stepIndexRef.current = stepIndex;

  const clearCanvas = useCallback(() => {
    strokesRef.current = [];
    activePtsRef.current.length = 0;
    hasActiveRef.current = false;
    originTimeRef.current = null;
    rendererRef.current?.clear();
    setStrokeCount(0);
  }, []);

  const commitSampleLine = useCallback(async () => {
    if (saving || strokesRef.current.length === 0) {
      return;
    }
    setSaving(true);
    try {
      const params: LayoutParamsInput = {
        ruleSpacing: 28,
        level: 'Body',
        strokeWidth: strokeWidths[1],
        slantCorrection: true,
      };
      const result = await normalizeLine(
        strokesRef.current,
        [],
        workingCalibRef.current,
        params,
      );
      const nextCalib =
        result.kind === 'words'
          ? result.updatedCalibration
          : {
              ...workingCalibRef.current,
              samples: workingCalibRef.current.samples + 1,
            };
      setWorkingCalib(nextCalib);
      workingCalibRef.current = nextCalib;
      clearCanvas();

      if (stepIndexRef.current >= SAMPLE_SENTENCES.length - 1) {
        await updateCalibration(nextCalib);
        setCalibrationModalOpen(false);
      } else {
        setStepIndex((prev) => prev + 1);
      }
    } finally {
      setSaving(false);
    }
  }, [
    saving,
    strokeWidths,
    clearCanvas,
    updateCalibration,
    setCalibrationModalOpen,
  ]);

  useEffect(() => {
    if (!open) {
      return;
    }
    setStepIndex(0);
    setWorkingCalib(useSettingsStore.getState().calibration);
    setStrokeCount(0);
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setCalibrationModalOpen(false);
      } else if (event.key === 'Enter' && strokesRef.current.length > 0) {
        event.preventDefault();
        event.stopPropagation();
        void commitSampleLine();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, setCalibrationModalOpen, commitSampleLine]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const canvas = canvasRef.current;
    const stripEl = stripRef.current;
    if (!canvas || !stripEl) {
      return;
    }

    const refreshRect = () => {
      const rect = stripEl.getBoundingClientRect();
      rectRef.current.left = rect.left;
      rectRef.current.top = rect.top;
    };
    refreshRect();

    const renderer = new InkRenderer(canvas, {
      strokeWidth: strokeWidths[1],
    });
    rendererRef.current = renderer;
    void renderer.init();

    const handler: StripSurfaceHandler = {
      onHover: (clientX, clientY) => {
        const dot = hoverDotRef.current;
        if (!dot) {
          return;
        }
        const x = clientX - rectRef.current.left;
        const y = clientY - rectRef.current.top;
        dot.style.opacity = '0.6';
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
        if (originTimeRef.current === null) {
          originTimeRef.current = t;
        }
        const relT = Math.max(0, t - originTimeRef.current);
        const x = clientX - rectRef.current.left;
        const y = clientY - rectRef.current.top;
        activePtsRef.current = [x, y, relT];
        hasActiveRef.current = true;
        renderer.beginStroke(x, y, relT);
      },
      onStrokeMove: (clientX, clientY, t) => {
        if (!hasActiveRef.current) {
          return;
        }
        const relT = Math.max(0, t - (originTimeRef.current ?? t));
        const x = clientX - rectRef.current.left;
        const y = clientY - rectRef.current.top;
        activePtsRef.current.push(x, y, relT);
        renderer.appendPoint(x, y, relT);
      },
      onStrokeEnd: () => {
        renderer.endStroke();
        if (hasActiveRef.current && activePtsRef.current.length >= 3) {
          strokesRef.current.push(new Float32Array(activePtsRef.current));
          setStrokeCount(strokesRef.current.length);
        }
        activePtsRef.current.length = 0;
        hasActiveRef.current = false;
      },
    };

    setActiveStripSurface(handler);
    window.addEventListener('resize', refreshRect);

    return () => {
      setActiveStripSurface(null);
      window.removeEventListener('resize', refreshRect);
      renderer.destroy();
      rendererRef.current = null;
      strokesRef.current = [];
    };
  }, [open, strokeWidths]);

  if (!open) {
    return null;
  }

  const promptText = SAMPLE_SENTENCES[stepIndex] ?? SAMPLE_SENTENCES[0];

  return (
    <div
      data-testid="calibration-modal-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close calibration modal"
        onClick={() => setCalibrationModalOpen(false)}
        className="fixed inset-0 border-0 p-0 bg-[rgba(14,15,17,0.72)] cursor-default"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Calibrate handwriting"
        data-testid="calibration-modal"
        style={{ width: '640px', maxWidth: 'calc(100vw - 32px)' }}
        className="relative z-10 rounded-[8px] border border-[var(--line)] bg-[var(--bg-raised)] text-[var(--text)] overflow-hidden flex flex-col"
      >
        <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between">
          <div>
            <h2 className="m-0 text-[14px] font-semibold text-[var(--text)]">
              Calibrate Handwriting
            </h2>
            <p className="m-0 mt-0.5 text-[12px] text-[var(--text-muted)]">
              Line {stepIndex + 1} of {SAMPLE_SENTENCES.length} · write
              naturally on the guide
            </p>
          </div>
          <button
            type="button"
            data-testid="calibration-close-btn"
            onClick={() => setCalibrationModalOpen(false)}
            className="px-2.5 py-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-page)] text-[12px] text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            Close
          </button>
        </div>

        <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between gap-4 bg-[var(--bg-page)]">
          <span className="text-[13px] text-[var(--text)]">
            Prompt: <strong className="font-medium">{promptText}</strong>
          </span>
          <span
            data-testid="calibration-metrics"
            style={{ fontFamily: 'var(--font-code)' }}
            className="text-[11px] text-[var(--text-muted)] shrink-0"
          >
            xH {workingCalib.xHeight.toFixed(1)} · gap{' '}
            {workingCalib.wordGap.toFixed(1)}
          </span>
        </div>

        <div
          ref={stripRef}
          data-testid="calibration-strip"
          data-writing-strip="true"
          className="ink-surface relative h-[190px] w-full bg-[var(--bg-raised)] overflow-hidden"
        >
          <div
            aria-hidden="true"
            style={{ top: '44%' }}
            className="absolute left-0 right-0 border-t border-dashed border-[var(--rule)] pointer-events-none"
          />
          <div
            aria-hidden="true"
            style={{ top: '72%' }}
            className="absolute left-0 right-0 h-px bg-[var(--line)] pointer-events-none"
          />
          <canvas
            ref={canvasRef}
            data-testid="calibration-canvas"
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
        </div>

        <div className="px-4 py-3 border-t border-[var(--line)] flex items-center justify-between gap-3">
          <button
            type="button"
            data-testid="calibration-clear-btn"
            onClick={clearCanvas}
            disabled={strokeCount === 0}
            className="px-3 py-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-page)] text-[12px] text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-40"
          >
            Clear Line
          </button>
          <button
            type="button"
            data-testid="calibration-save-line-btn"
            disabled={strokeCount === 0 || saving}
            onClick={() => void commitSampleLine()}
            className="px-3 py-1 rounded-[6px] border border-[var(--accent)] bg-[var(--bg-page)] text-[12px] text-[var(--accent)] disabled:opacity-40"
          >
            {stepIndex >= SAMPLE_SENTENCES.length - 1
              ? 'Save & Finish'
              : 'Next Line'}
          </button>
        </div>
      </div>
    </div>
  );
}
