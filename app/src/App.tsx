import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  type CommandContext,
  executeCommand,
  pasteCodeIntoEditor,
} from './app/commands';
import { FixtureRecorder } from './dev/FixtureRecorder';
import { PenTestPage } from './dev/PenTestPage';
import {
  canSplitInkWordAtSelection,
  splitInkWordAtSelection,
} from './editor/extensions/BlockActions';
import { InputRouter } from './input/inputRouter';
import {
  getActivePageSurface,
  getActiveStripSurface,
  getStripControl,
  type StripSurfaceHandler,
} from './input/stripSurfaceBridge';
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
import { useSettingsStore } from './stores/settingsStore';
import { useTreeStore } from './stores/treeStore';
import { CalibrationModal } from './strip/CalibrationModal';

function isInputFocusedOutsideEditor(target: Element | null): boolean {
  if (!target) {
    return false;
  }
  if (target.closest('.cm-editor') !== null) {
    return true;
  }
  if (target.closest('.ProseMirror') !== null) {
    return false;
  }
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.hasAttribute('data-sumi-toggle-summary')
  );
}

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
  const calibrationModalOpen = useSettingsStore(
    (state) => state.calibrationModalOpen,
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
        await useSettingsStore.getState().loadSettings();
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
      overlayOpen: paletteOpen || templatePickerOpen || calibrationModalOpen,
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
      calibrationModalOpen,
      setPaletteOpen,
      setTemplatePickerOpen,
      createAndOpenNewPage,
      navigateRelativePage,
      pasteCodeFromClipboard,
    ],
  );

  useEffect(() => {
    let penInsideStrip = true;
    let activeEraseTarget: StripSurfaceHandler | null = null;
    let activeLassoTarget: StripSurfaceHandler | null = null;

    const getLiveCommandContext = (): CommandContext => {
      const uiState = useEditorUiStore.getState();
      const calibOpen = useSettingsStore.getState().calibrationModalOpen;
      return {
        editor: uiState.activeEditor,
        overlayOpen:
          uiState.paletteOpen || uiState.templatePickerOpen || calibOpen,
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

    const resolveTarget = (): StripSurfaceHandler | null => {
      if (penInsideStrip || !getActivePageSurface()) {
        return getActiveStripSurface();
      }
      return getActivePageSurface();
    };

    const router = new InputRouter({
      getMode: () => useModeStore.getState().mode,
      onPenTargetChange: (insideStrip) => {
        if (penInsideStrip !== insideStrip) {
          if (insideStrip) {
            getActivePageSurface()?.onHoverLeave?.();
          } else {
            getActiveStripSurface()?.onHoverLeave?.();
          }
          penInsideStrip = insideStrip;
        }
      },
      onHover: (x, y, effectiveMode) => {
        resolveTarget()?.onHover?.(x, y, effectiveMode);
      },
      onHoverLeave: () => {
        getActiveStripSurface()?.onHoverLeave?.();
        getActivePageSurface()?.onHoverLeave?.();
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
        activeLassoTarget = resolveTarget();
        activeLassoTarget?.onLassoStart?.(x, y, t);
      },
      onLassoMove: (x, y, t) => {
        activeLassoTarget?.onLassoMove?.(x, y, t);
      },
      onLassoEnd: () => {
        activeLassoTarget?.onLassoEnd?.();
        activeLassoTarget = null;
      },
      onEraseStart: (x, y, t) => {
        activeEraseTarget = resolveTarget();
        activeEraseTarget?.onEraseStart?.(x, y, t);
      },
      onEraseMove: (x, y, t) => {
        activeEraseTarget?.onEraseMove?.(x, y, t);
      },
      onEraseEnd: () => {
        activeEraseTarget?.onEraseEnd?.();
        activeEraseTarget = null;
      },
      onLassoHoldChange: (active) => {
        useModeStore.getState().setLassoActive(active);
      },
      onPenNotDetected: () => {
        useModeStore.getState().setPenNotDetectedBanner(true);
      },
      onCommand: (commandId) =>
        executeCommand(commandId, getLiveCommandContext()),
      onStripKeyDown: (event) => {
        const ctx = getLiveCommandContext();
        if (ctx.overlayOpen) {
          return false;
        }
        const active =
          typeof document !== 'undefined' ? document.activeElement : null;
        if (isInputFocusedOutsideEditor(active)) {
          return false;
        }
        const strip = getStripControl();
        if (strip?.hasStrokes()) {
          if (
            event.key === 'Enter' &&
            !event.ctrlKey &&
            !event.altKey &&
            !event.metaKey
          ) {
            void strip.commit(event.shiftKey ? 'lineBreak' : 'paragraph');
            return true;
          }
          if (
            (event.key === ' ' || event.code === 'Space') &&
            !event.ctrlKey &&
            !event.altKey &&
            !event.metaKey &&
            !event.shiftKey
          ) {
            return strip.forceWordBreak();
          }
          return false;
        }
        if (
          (event.key === ' ' || event.code === 'Space') &&
          !event.ctrlKey &&
          !event.altKey &&
          !event.metaKey &&
          !event.shiftKey
        ) {
          if (active && active.closest('.ProseMirror') !== null) {
            return false;
          }
          if (ctx.editor && canSplitInkWordAtSelection(ctx.editor)) {
            void splitInkWordAtSelection(ctx.editor);
            return true;
          }
        }
        return false;
      },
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
      <CalibrationModal />
      <CheatSheet open={cheatSheetOpen} />
      <PerfOverlay />
    </div>
  );
}
