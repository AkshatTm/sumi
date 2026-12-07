import { useEffect, useState } from 'react';
import { useModeStore } from '../stores/modeStore';
import { type PerfSnapshot, perfTracker } from './perfTracker';

export function PerfOverlay() {
  const open = useModeStore((state) => state.perfOverlayOpen);
  const backend = useModeStore((state) => state.gpuInfo.backend);
  const [snapshot, setSnapshot] = useState<PerfSnapshot>(() =>
    perfTracker.getSnapshot(),
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    setSnapshot(perfTracker.getSnapshot());
    const id = window.setInterval(() => {
      setSnapshot(perfTracker.getSnapshot());
    }, 250);
    return () => {
      window.clearInterval(id);
    };
  }, [open]);

  if (!open) {
    return null;
  }

  return (
    <aside
      data-testid="perf-overlay"
      className="fixed top-3 right-3 z-50 pointer-events-none px-3 py-2 rounded-[6px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] leading-[1.45] font-[var(--font-code)] text-[var(--text)]"
      style={{ fontFamily: 'var(--font-code)' }}
    >
      <div className="flex items-center justify-between gap-4">
        <span className="text-[var(--text-muted)]">FPS</span>
        <span>{snapshot.fps.toFixed(1)}</span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[var(--text-muted)]">Pen p50/p95</span>
        <span>
          {snapshot.penLatencyP50Ms.toFixed(1)} /{' '}
          {snapshot.penLatencyP95Ms.toFixed(1)} ms
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[var(--text-muted)]">Commit p95</span>
        <span>{snapshot.commitP95Ms.toFixed(1)} ms</span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[var(--text-muted)]">Renderer</span>
        <span>{backend}</span>
      </div>
    </aside>
  );
}
