import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  type CommandContext,
  executeCommand,
  pasteCodeIntoEditor,
} from './app/commands';
import { FixtureRecorder } from './dev/FixtureRecorder';
import { PenTestPage } from './dev/PenTestPage';
import { InputRouter } from './input/inputRouter';
import { getActiveStripSurface } from './input/stripSurfaceBridge';
import { getRuntimeInfo } from './ipc/client';
import type { RuntimeInfo } from './ipc/types';
import { RegisterPage } from './page/RegisterPage';
import { CheatSheet } from './palette/CheatSheet';
import { CommandPalette } from './palette/CommandPalette';
import { TemplatePicker } from './palette/TemplatePicker';
import { PerfOverlay } from './perf/PerfOverlay';
import { Sidebar } from './sidebar/Sidebar';
import { useEditorUiStore } from './stores/editorUiStore';
import { type DevTab, useModeStore } from './stores/modeStore';
import { usePageStore } from './stores/pageStore';
import { useTreeStore } from './stores/treeStore';

export function App() {
  const activeDevTab = useModeStore((state) => state.activeDevTab);
  const workspaceView = useModeStore((state) => state.workspaceView);
  const fullPage = useModeStore((state) => state.fullPage);
  const sidebarOpen = useModeStore((state) => state.sidebarOpen);
  const setActiveDevTab = useModeStore((state) => state.setActiveDevTab);
  const setWorkspaceView = useModeStore((state) => state.setWorkspaceView);

  const activeEditor = useEditorUiStore((state) => state.activeEditor);
  const paletteOpen = useEditorUiStore((state) => state.paletteOpen);
  const templatePickerOpen = useEditorUiStore(
    (state) => state.templatePickerOpen,
  );
  const cheatSheetOpen = useEditorUiStore((state) => state.cheatSheetOpen);
  const setPaletteOpen = useEditorUiStore((state) => state.setPaletteOpen);
  const setTemplatePickerOpen = useEditorUiStore(
    (state) => state.setTemplatePickerOpen,
  );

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

    void (async () => {
      try {
        await useTreeStore.getState().loadTree();
        await usePageStore.getState().loadTemplates();
        await usePageStore.getState().refreshDbStatus();
        if (!active) {
          return;
        }
        const currentPageId = usePageStore.getState().activePage?.id;
        if (!currentPageId) {
          const pages = useTreeStore.getState().getFlatPageOrder();
          if (pages[0]) {
            await usePageStore.getState().openPage(pages[0].id);
          }
        }
      } catch {
        useTreeStore.setState({ loading: false });
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const createAndOpenNewPage = useCallback(async () => {
    const sectionId = await useTreeStore.getState().ensureDefaultSection();
    const pageId = await useTreeStore
      .getState()
      .createPage(sectionId, 'Untitled');
    await usePageStore.getState().openPage(pageId);
  }, []);

  const navigateRelativePage = useCallback(async (delta: -1 | 1) => {
    const pages = useTreeStore.getState().getFlatPageOrder();
    if (pages.length === 0) {
      return;
    }
    const activeId = usePageStore.getState().activePage?.id ?? null;
    const currentIdx = pages.findIndex((p) => p.id === activeId);
    const nextIdx =
      currentIdx === -1
        ? 0
        : (currentIdx + delta + pages.length) % pages.length;
    const target = pages[nextIdx];
    if (target) {
      await usePageStore.getState().openPage(target.id);
    }
  }, []);

  const pasteCodeFromClipboard = useCallback(async () => {
    const editor = useEditorUiStore.getState().activeEditor;
    if (!editor) {
      return;
    }
    await pasteCodeIntoEditor(editor);
  }, []);

  const commandContext = useMemo<CommandContext>(
    () => ({
      editor: activeEditor,
      overlayOpen: paletteOpen || templatePickerOpen,
      openPalette: () => {
        setTemplatePickerOpen(false);
        setPaletteOpen(!paletteOpen);
      },
      closePalette: () => setPaletteOpen(false),
      openTemplatePicker: () => {
        setPaletteOpen(false);
        setTemplatePickerOpen(true);
      },
      createNewPage: createAndOpenNewPage,
      navigatePage: navigateRelativePage,
      pasteCodeFromClipboard,
    }),
    [
      activeEditor,
      paletteOpen,
      templatePickerOpen,
      setPaletteOpen,
      setTemplatePickerOpen,
      createAndOpenNewPage,
      navigateRelativePage,
      pasteCodeFromClipboard,
    ],
  );

  useEffect(() => {
    const getLiveCommandContext = (): CommandContext => {
      const uiState = useEditorUiStore.getState();
      return {
        editor: uiState.activeEditor,
        overlayOpen: uiState.paletteOpen || uiState.templatePickerOpen,
        openPalette: () => {
          uiState.setTemplatePickerOpen(false);
          uiState.togglePalette();
        },
        closePalette: () => uiState.setPaletteOpen(false),
        openTemplatePicker: () => {
          uiState.setPaletteOpen(false);
          uiState.setTemplatePickerOpen(true);
        },
        createNewPage: createAndOpenNewPage,
        navigatePage: navigateRelativePage,
        pasteCodeFromClipboard,
      };
    };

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
      onCommand: (commandId) =>
        executeCommand(commandId, getLiveCommandContext()),
      onChordStateChange: (chord) => {
        useEditorUiStore.getState().setChordState(chord);
      },
      onCheatSheetChange: (visible) => {
        useEditorUiStore.getState().setCheatSheetOpen(visible);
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
  }, [createAndOpenNewPage, navigateRelativePage, pasteCodeFromClipboard]);

  const tabs: { id: DevTab; label: string }[] = [
    { id: 'pen-test', label: 'Pen & GPU Test' },
    { id: 'fixture-recorder', label: 'Fixture Recorder' },
  ];

  const showSidebar = !fullPage && sidebarOpen;

  if (import.meta.env.DEV && workspaceView === 'p0-spike') {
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

              <button
                type="button"
                data-testid="back-to-workspace-btn"
                onClick={() => setWorkspaceView('workspace')}
                className="h-[28px] px-3 rounded-[6px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] text-[var(--accent)] text-left"
              >
                Back to Workspace
              </button>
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

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg-app)] text-[var(--text)]">
      {showSidebar && <Sidebar />}
      <main className="flex-1 min-w-0 h-full overflow-hidden flex flex-col">
        <RegisterPage />
      </main>
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        commandContext={commandContext}
      />
      <TemplatePicker
        open={templatePickerOpen}
        onClose={() => setTemplatePickerOpen(false)}
      />
      <CheatSheet open={cheatSheetOpen} />
      <PerfOverlay />
    </div>
  );
}
