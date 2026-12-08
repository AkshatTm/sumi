import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  type CommandContext,
  executeCommand,
  pasteCodeIntoEditor,
} from './app/commands';
import { ExportDialog } from './components/ExportDialog';
import { HistoryModal } from './components/HistoryModal';
import { PageLinkModal } from './components/PageLinkModal';
import { QuickSwitcher } from './components/QuickSwitcher';
import { SearchModal } from './components/SearchModal';
import { SettingsModal } from './components/SettingsModal';
import { TocModal } from './components/TocModal';
import { TrashScreen } from './components/TrashScreen';
import { FixtureRecorder } from './dev/FixtureRecorder';
import { PenTestPage } from './dev/PenTestPage';
import {
  copyLassoedStrokes,
  deleteLassoedStrokes,
  pasteCopiedSketchStrokes,
} from './draw/sketchActions';
import {
  canSplitInkWordAtSelection,
  splitInkWordAtSelection,
} from './editor/extensions/BlockActions';
import { InputRouter } from './input/inputRouter';
import {
  getActiveDrawSurface,
  getActivePagePanHandler,
  getActivePageSurface,
  getActiveStripSurface,
  getStripControl,
  type StripSurfaceHandler,
} from './input/stripSurfaceBridge';
import { getRuntimeInfo, isTauriRuntime } from './ipc/client';
import type { RuntimeInfo } from './ipc/types';
import { navigateBack, navigateForward } from './navigation/navigate';
import { useNavigationAvailability } from './navigation/useNavigationAvailability';
import { useFirstRunWelcome, WelcomeTour } from './onboarding/WelcomeTour';
import { useEmptyStateStore } from './page/emptyStateStore';
import { RegisterPage } from './page/RegisterPage';
import { CheatSheet } from './palette/CheatSheet';
import { CommandPalette } from './palette/CommandPalette';
import { TemplatePicker } from './palette/TemplatePicker';
import { useLayoutStore } from './panes/layoutStore';
import { NotebookPane } from './panes/NotebookPane';
import { PageListPane } from './panes/PageListPane';
import { TitleBar } from './panes/TitleBar';
import { useSelectionSync } from './panes/useSelectionSync';
import { PerfOverlay } from './perf/PerfOverlay';
import { getRouterKeymap, loadKeymap } from './settings/keymapStore';
import {
  NotebookSettings,
  useNotebookFonts,
} from './settings/NotebookSettings';
import { useEditorUiStore } from './stores/editorUiStore';
import { useInkStore } from './stores/inkStore';
import { type DevTab, useModeStore } from './stores/modeStore';
import { usePageMetaStore } from './stores/pageMetaStore';
import { usePageStore } from './stores/pageStore';
import { useScreensStore } from './stores/screensStore';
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
  const pageListOpen = useLayoutStore((state) => state.pageListOpen);
  const setActiveDevTab = useModeStore((state) => state.setActiveDevTab);
  const setWorkspaceView = useModeStore((state) => state.setWorkspaceView);

  const activeEditor = useEditorUiStore((state) => state.activeEditor);
  const paletteOpen = useEditorUiStore((state) => state.paletteOpen);
  const templatePickerOpen = useEditorUiStore(
    (state) => state.templatePickerOpen,
  );
  const quickSwitcherOpen = useEditorUiStore(
    (state) => state.quickSwitcherOpen,
  );
  const searchModalOpen = useEditorUiStore((state) => state.searchModalOpen);
  const tocModalOpen = useEditorUiStore((state) => state.tocModalOpen);
  const pageLinkModalOpen = useEditorUiStore(
    (state) => state.pageLinkModalOpen,
  );
  const historyModalOpen = useEditorUiStore((state) => state.historyModalOpen);
  const cheatSheetOpen = useEditorUiStore((state) => state.cheatSheetOpen);
  const setPaletteOpen = useEditorUiStore((state) => state.setPaletteOpen);
  const setTemplatePickerOpen = useEditorUiStore(
    (state) => state.setTemplatePickerOpen,
  );
  const setQuickSwitcherOpen = useEditorUiStore(
    (state) => state.setQuickSwitcherOpen,
  );
  const setSearchModalOpen = useEditorUiStore(
    (state) => state.setSearchModalOpen,
  );
  const setTocModalOpen = useEditorUiStore((state) => state.setTocModalOpen);
  const setPageLinkModalOpen = useEditorUiStore(
    (state) => state.setPageLinkModalOpen,
  );
  const setHistoryModalOpen = useEditorUiStore(
    (state) => state.setHistoryModalOpen,
  );
  const calibrationModalOpen = useSettingsStore(
    (state) => state.calibrationModalOpen,
  );
  const openScreen = useScreensStore((state) => state.openScreen);
  const closeScreen = useScreensStore((state) => state.close);
  const activePageId = usePageStore((state) => state.activePage?.id ?? null);
  const activeSectionId = usePageStore(
    (state) => state.activePage?.sectionId ?? null,
  );
  const activeNotebookId = useTreeStore((state) =>
    activeSectionId === null
      ? null
      : (state.notebooks.find((notebook) =>
          notebook.sections.some((section) => section.id === activeSectionId),
        )?.id ?? null),
  );
  useNotebookFonts(activeNotebookId);
  const { canGoBack, canGoForward } = useNavigationAvailability();

  useSelectionSync();
  useFirstRunWelcome();

  useEffect(() => {
    if (isTauriRuntime()) {
      document.documentElement.dataset.tauri = 'true';
    }
  }, []);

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
        await loadKeymap();
        await useLayoutStore.getState().loadLayoutSettings();
        await usePageMetaStore.getState().load();
        await useEmptyStateStore.getState().load();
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

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void usePageStore.getState().savePeriodicCheckpoint();
    }, 300_000);
    return () => {
      window.clearInterval(intervalId);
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

  const anyModalOpen =
    paletteOpen ||
    templatePickerOpen ||
    quickSwitcherOpen ||
    searchModalOpen ||
    tocModalOpen ||
    pageLinkModalOpen ||
    historyModalOpen ||
    calibrationModalOpen ||
    openScreen !== null;

  const commandContext = useMemo<CommandContext>(
    () => ({
      editor: activeEditor,
      overlayOpen: anyModalOpen,
      openPalette: () => useEditorUiStore.getState().togglePalette(),
      closePalette: () => setPaletteOpen(false),
      openQuickSwitcher: () =>
        useEditorUiStore.getState().toggleQuickSwitcher(),
      openSearchModal: () => useEditorUiStore.getState().toggleSearchModal(),
      openFindOnPage: () => useEditorUiStore.getState().openFindBar(),
      openTocModal: () => useEditorUiStore.getState().toggleTocModal(),
      openPageLinkModal: () =>
        useEditorUiStore.getState().togglePageLinkModal(),
      openHistoryModal: () => useEditorUiStore.getState().toggleHistoryModal(),
      openSettings: () => useScreensStore.getState().show('settings'),
      openTrash: () => useScreensStore.getState().show('trash'),
      openExport: () => useScreensStore.getState().show('export'),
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
      anyModalOpen,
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
          uiState.paletteOpen ||
          uiState.templatePickerOpen ||
          uiState.quickSwitcherOpen ||
          uiState.searchModalOpen ||
          uiState.tocModalOpen ||
          uiState.pageLinkModalOpen ||
          uiState.historyModalOpen ||
          calibOpen ||
          useScreensStore.getState().openScreen !== null,
        openPalette: () => uiState.togglePalette(),
        closePalette: () => uiState.setPaletteOpen(false),
        openQuickSwitcher: () => uiState.toggleQuickSwitcher(),
        openSearchModal: () => uiState.toggleSearchModal(),
        openFindOnPage: () => uiState.openFindBar(),
        openTocModal: () => uiState.toggleTocModal(),
        openPageLinkModal: () => uiState.togglePageLinkModal(),
        openHistoryModal: () => uiState.toggleHistoryModal(),
        openSettings: () => useScreensStore.getState().show('settings'),
        openTrash: () => useScreensStore.getState().show('trash'),
        openExport: () => useScreensStore.getState().show('export'),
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
      if (useModeStore.getState().mode === 'draw' && getActiveDrawSurface()) {
        return getActiveDrawSurface();
      }
      if (penInsideStrip || !getActivePageSurface()) {
        return getActiveStripSurface();
      }
      return getActivePageSurface();
    };

    const getActiveRuleSpacing = (): number => {
      const activePage = usePageStore.getState().activePage;
      if (!activePage) {
        return 28;
      }
      const nb = useTreeStore
        .getState()
        .notebooks.find((n) =>
          n.sections.some((sec) => sec.id === activePage.sectionId),
        );
      return nb?.ruleSpacing ?? 28;
    };

    const router = new InputRouter({
      getMode: () => useModeStore.getState().mode,
      getKeymap: getRouterKeymap,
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
      onPenModifiers: (shiftKey, altKey) => {
        getActiveDrawSurface()?.onModifiers?.(shiftKey, altKey);
      },
      onPanDelta: (dx, dy) => {
        getActivePagePanHandler()?.(dx, dy);
      },
      onHover: (x, y, effectiveMode) => {
        resolveTarget()?.onHover?.(x, y, effectiveMode);
      },
      onHoverLeave: () => {
        getActiveStripSurface()?.onHoverLeave?.();
        getActivePageSurface()?.onHoverLeave?.();
        getActiveDrawSurface()?.onHoverLeave?.();
      },
      onStrokeStart: (x, y, t, mode, pressure) => {
        if (mode === 'draw') {
          getActiveDrawSurface()?.onStrokeStart?.(x, y, t, mode, pressure);
          return;
        }
        getActiveStripSurface()?.onStrokeStart?.(x, y, t, mode, pressure);
      },
      onStrokeMove: (x, y, t, mode, pressure) => {
        if (mode === 'draw') {
          getActiveDrawSurface()?.onStrokeMove?.(x, y, t, mode, pressure);
          return;
        }
        getActiveStripSurface()?.onStrokeMove?.(x, y, t, mode, pressure);
      },
      onStrokePredicted: (predicted, mode) => {
        if (mode === 'draw') {
          getActiveDrawSurface()?.onStrokePredicted?.(predicted, mode);
          return;
        }
        getActiveStripSurface()?.onStrokePredicted?.(predicted, mode);
      },
      onStrokeEnd: (mode) => {
        if (mode === 'draw') {
          getActiveDrawSurface()?.onStrokeEnd?.(mode);
          return;
        }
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
        const currentMode = useModeStore.getState().mode;
        if (currentMode === 'draw') {
          if (
            event.key === 'Escape' &&
            !event.ctrlKey &&
            !event.altKey &&
            !event.metaKey &&
            !event.shiftKey
          ) {
            const inkState = useInkStore.getState();
            if (inkState.lassoedSketchSelection !== null) {
              inkState.setLassoedSketchSelection(null);
              return true;
            }
            useModeStore.getState().setMode('write');
            return true;
          }

          const lassoed = useInkStore.getState().lassoedSketchSelection;
          const hasSketchSelection =
            lassoed !== null && lassoed.strokeIds.length > 0;
          if (
            hasSketchSelection &&
            (event.key === 'Backspace' || event.key === 'Delete') &&
            !event.ctrlKey &&
            !event.altKey &&
            !event.metaKey &&
            !event.shiftKey
          ) {
            return ctx.editor ? deleteLassoedStrokes(ctx.editor) : false;
          }

          if (
            (event.ctrlKey || event.metaKey) &&
            !event.shiftKey &&
            !event.altKey
          ) {
            const lower = event.key.toLowerCase();
            if (lower === 'c' && hasSketchSelection && ctx.editor) {
              return copyLassoedStrokes(ctx.editor);
            }
            if (
              lower === 'v' &&
              useInkStore.getState().copiedSketchStrokes.length > 0 &&
              ctx.editor
            ) {
              void pasteCopiedSketchStrokes(ctx.editor, getActiveRuleSpacing());
              return true;
            }
          }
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
  const showPageList = !fullPage && pageListOpen;

  if (import.meta.env.DEV && workspaceView === 'p0-spike') {
    return (
      <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg-app)] text-[var(--text)]">
        {showSidebar && (
          <aside className="w-[260px] shrink-0 h-full border-r border-[var(--line)] bg-[var(--bg-app)] flex flex-col justify-between">
            <div className="p-3 flex flex-col gap-4">
              <div className="px-2 py-1 border-b border-[var(--line)] flex items-baseline justify-between">
                <span className="text-[14px] font-semibold tracking-tight text-[var(--text)]">
                  Sumi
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
    <div className="flex flex-col h-screen w-screen overflow-hidden text-[var(--text)]">
      <TitleBar
        onBack={canGoBack ? () => void navigateBack() : undefined}
        onForward={canGoForward ? () => void navigateForward() : undefined}
      />
      <div className="flex flex-1 min-h-0">
        <NotebookPane open={showSidebar} />
        <PageListPane open={showPageList} />
        <main className="flex-1 min-w-0 h-full overflow-hidden flex flex-col bg-[var(--bg-page)]">
          <RegisterPage />
        </main>
      </div>
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        commandContext={commandContext}
      />
      <QuickSwitcher
        open={quickSwitcherOpen}
        onClose={() => setQuickSwitcherOpen(false)}
      />
      <SearchModal
        open={searchModalOpen}
        onClose={() => setSearchModalOpen(false)}
      />
      <TocModal open={tocModalOpen} onClose={() => setTocModalOpen(false)} />
      <PageLinkModal
        open={pageLinkModalOpen}
        onClose={() => setPageLinkModalOpen(false)}
      />
      <HistoryModal
        open={historyModalOpen}
        onClose={() => setHistoryModalOpen(false)}
      />
      <NotebookSettings
        open={openScreen === 'notebookSettings'}
        onClose={closeScreen}
        notebookId={activeNotebookId}
      />
      <SettingsModal
        open={openScreen === 'settings'}
        onClose={closeScreen}
        notebookId={activeNotebookId}
      />
      <TrashScreen
        open={openScreen === 'trash'}
        onClose={closeScreen}
        onRestored={() => void useTreeStore.getState().loadTree()}
      />
      <ExportDialog
        open={openScreen === 'export'}
        onClose={closeScreen}
        pageId={activePageId}
        notebookId={activeNotebookId}
      />
      <TemplatePicker
        open={templatePickerOpen}
        onClose={() => setTemplatePickerOpen(false)}
      />
      <WelcomeTour />
      <CalibrationModal />
      <CheatSheet open={cheatSheetOpen} />
      <PerfOverlay />
    </div>
  );
}
