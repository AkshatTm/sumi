import { useEffect, useState } from 'react';
import { FixtureRecorder } from './dev/FixtureRecorder';
import { PenTestPage } from './dev/PenTestPage';
import { InputRouter } from './input/inputRouter';
import { getActiveStripSurface } from './input/stripSurfaceBridge';
import { getRuntimeInfo } from './ipc/client';
import type { RuntimeInfo } from './ipc/types';
import { PerfOverlay } from './perf/PerfOverlay';
import { type DevTab, useModeStore } from './stores/modeStore';

export function App() {
  const activeDevTab = useModeStore((state) => state.activeDevTab);
  const fullPage = useModeStore((state) => state.fullPage);
  const sidebarOpen = useModeStore((state) => state.sidebarOpen);
  const setActiveDevTab = useModeStore((state) => state.setActiveDevTab);

  const [runtimeInfo, setRuntimeInfo] = useState<RuntimeInfo>({
    appName: 'Sumi',
    version: '0.1.0',
    debug: true,
  });

  useEffect(() => {
    let active = true;
    void getRuntimeInfo().then((info) => {
      if (active) {
        setRuntimeInfo(info);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const router = new InputRouter({
      getMode: () => useModeStore.getState().mode,
      onHover: (x, y, effectiveMode) => {
        getActiveStripSurface()?.onHover?.(x, y, effectiveMode);
      },
      onHoverLeave: () => {
        getActiveStripSurface()?.onHoverLeave?.();
      },
      onStrokeStart: (x, y, t, mode, pressure) => {
        getActiveStripSurface()?.onStrokeStart?.(x, y, t, mode, pressure);
      },
      onStrokeMove: (x, y, t, mode, pressure) => {
        getActiveStripSurface()?.onStrokeMove?.(x, y, t, mode, pressure);
      },
      onStrokePredicted: (predicted, mode) => {
        getActiveStripSurface()?.onStrokePredicted?.(predicted, mode);
      },
      onStrokeEnd: (mode) => {
        getActiveStripSurface()?.onStrokeEnd?.(mode);
      },
      onLassoStart: (x, y, t) => {
        getActiveStripSurface()?.onLassoStart?.(x, y, t);
      },
      onLassoMove: (x, y, t) => {
        getActiveStripSurface()?.onLassoMove?.(x, y, t);
      },
      onLassoEnd: () => {
        getActiveStripSurface()?.onLassoEnd?.();
      },
      onEraseStart: (x, y, t) => {
        getActiveStripSurface()?.onEraseStart?.(x, y, t);
      },
      onEraseMove: (x, y, t) => {
        getActiveStripSurface()?.onEraseMove?.(x, y, t);
      },
      onEraseEnd: () => {
        getActiveStripSurface()?.onEraseEnd?.();
      },
      onLassoHoldChange: (active) => {
        useModeStore.getState().setLassoActive(active);
      },
      onPenNotDetected: () => {
        useModeStore.getState().setPenNotDetectedBanner(true);
      },
      onTogglePerfOverlay: () => {
        useModeStore.getState().togglePerfOverlay();
      },
      onToggleDrawMode: () => {
        useModeStore.getState().toggleDrawMode();
      },
      onToggleEraseMode: () => {
        useModeStore.getState().toggleEraseMode();
      },
      onToggleFullPage: () => {
        useModeStore.getState().toggleFullPage();
      },
      onTelemetry: (telemetry) => {
        getActiveStripSurface()?.onTelemetry?.(telemetry);
      },
      onPointerLift: (telemetry) => {
        useModeStore.getState().setLastPointerEventSummary(telemetry);
      },
    });

    router.attach();
    return () => {
      router.detach();
    };
  }, []);

  const tabs: { id: DevTab; label: string }[] = [
    { id: 'pen-test', label: 'Pen & GPU Test' },
    { id: 'fixture-recorder', label: 'Fixture Recorder' },
  ];

  const showSidebar = !fullPage && sidebarOpen;

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg-app)] text-[var(--text)]">
      {showSidebar && (
        <aside className="w-[260px] shrink-0 h-full border-r border-[var(--line)] bg-[var(--bg-app)] flex flex-col justify-between">
          <div className="p-3 flex flex-col gap-4">
            <div className="px-2 py-1 border-b border-[var(--line)] flex items-baseline justify-between">
              <span className="text-[14px] font-semibold tracking-tight text-[var(--text)]">
                Sumi 墨
              </span>
              <span className="text-[12px] text-[var(--text-muted)]">
                P0 Spike
              </span>
            </div>

            <nav className="flex flex-col gap-1" aria-label="Developer tools">
              {tabs.map((tab) => {
                const active = activeDevTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveDevTab(tab.id)}
                    className="relative h-[28px] px-3 rounded-[6px] text-left text-[13px] flex items-center"
                    style={{
                      backgroundColor: active
                        ? 'var(--bg-raised)'
                        : 'transparent',
                      color: active ? 'var(--text)' : 'var(--text-muted)',
                    }}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1 bottom-1 w-[2px] bg-[var(--accent)]"
                      />
                    )}
                    {tab.label}
                  </button>
                );
              })}
            </nav>

            <div className="px-2 pt-3 border-t border-[var(--line)] flex flex-col gap-1.5 text-[12px] text-[var(--text-muted)]">
              <div className="flex justify-between">
                <span>Perf overlay</span>
                <span style={{ fontFamily: 'var(--font-code)' }}>
                  Ctrl+Shift+F12
                </span>
              </div>
              <div className="flex justify-between">
                <span>Full page</span>
                <span style={{ fontFamily: 'var(--font-code)' }}>F11</span>
              </div>
              <div className="flex justify-between">
                <span>Free-draw</span>
                <span style={{ fontFamily: 'var(--font-code)' }}>Ctrl+T</span>
              </div>
              <div className="flex justify-between">
                <span>Eraser</span>
                <span style={{ fontFamily: 'var(--font-code)' }}>
                  Alt / Ctrl+E
                </span>
              </div>
              <div className="flex justify-between">
                <span>Lasso</span>
                <span style={{ fontFamily: 'var(--font-code)' }}>
                  Upper / F13
                </span>
              </div>
            </div>
          </div>

          <div className="h-[24px] px-3 border-t border-[var(--line)] flex items-center justify-between text-[12px] text-[var(--text-faint)]">
            <span>
              {runtimeInfo.appName} v{runtimeInfo.version}
            </span>
            <span>Offline</span>
          </div>
        </aside>
      )}

      <main className="flex-1 min-w-0 h-full">
        {activeDevTab === 'pen-test' ? <PenTestPage /> : <FixtureRecorder />}
      </main>

      <PerfOverlay />
    </div>
  );
}
