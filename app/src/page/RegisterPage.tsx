import { useMemo } from 'react';
import { SumiEditor } from '../editor/SumiEditor';
import { useEditorUiStore } from '../stores/editorUiStore';
import { useModeStore } from '../stores/modeStore';
import { usePageStore } from '../stores/pageStore';
import { useTreeStore } from '../stores/treeStore';

const RULE_SPACING_OPTIONS = [24, 28, 32, 36] as const;

function formatPageDate(timestamp: number): string {
  const ms =
    timestamp > 0 && timestamp < 10_000_000_000 ? timestamp * 1000 : timestamp;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function RegisterPage() {
  const activePage = usePageStore((state) => state.activePage);
  const saveStatus = usePageStore((state) => state.saveStatus);
  const saveError = usePageStore((state) => state.saveError);
  const zoom = usePageStore((state) => state.zoom);
  const dbStatus = usePageStore((state) => state.dbStatus);
  const checkpointNotice = usePageStore((state) => state.checkpointNotice);
  const updateTitle = usePageStore((state) => state.updateTitle);
  const updateDocJson = usePageStore((state) => state.updateDocJson);
  const dismissCheckpointNotice = usePageStore(
    (state) => state.dismissCheckpointNotice,
  );
  const clearSaveError = usePageStore((state) => state.clearSaveError);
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

  const setActiveEditor = useEditorUiStore((state) => state.setActiveEditor);
  const chordState = useEditorUiStore((state) => state.chordState);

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

  const ruleSpacing = activeNotebook?.ruleSpacing ?? 28;
  const formattedDate = useMemo(
    () => (activePage ? formatPageDate(activePage.createdAt) : ''),
    [activePage],
  );

  const hasIntegrityWarning = dbStatus !== null && !dbStatus.integrityOk;

  return (
    <div
      data-mode={mode}
      className="relative flex flex-col h-full min-h-0 bg-[var(--bg-app)]"
    >
      {(hasIntegrityWarning ||
        (saveStatus === 'error' && saveError !== null) ||
        checkpointNotice !== null ||
        penNotDetectedBanner ||
        (gpuWarningBanner && gpuWarningReason !== null)) && (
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
                  Restore Latest Backup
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
        </div>
      )}

      <div
        data-testid="register-scroll-viewport"
        style={{ touchAction: 'auto' }}
        className="flex-1 min-h-0 overflow-auto py-6 px-6 flex justify-center items-start"
      >
        {activePage === null ? (
          <div
            data-testid="empty-page-state"
            className="mt-24 text-[14px] text-[var(--text-muted)] text-center"
          >
            Press Ctrl+N for a new page, or Ctrl+Shift+N for a template.
          </div>
        ) : (
          <article
            data-testid="register-page-sheet"
            data-zoom={zoom.toFixed(2)}
            data-rule-spacing={String(ruleSpacing)}
            style={
              {
                width: '760px',
                transform: zoom === 1 ? undefined : `scale(${zoom})`,
                transformOrigin: 'top center',
                '--rule-spacing': `${ruleSpacing}px`,
              } as React.CSSProperties
            }
            className="relative shrink-0 bg-[var(--bg-page)] border border-[var(--line)] pl-[56px] pr-[32px] pt-6 pb-10"
          >
            <div
              data-testid="register-margin-line"
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-0 left-[40px] w-px bg-[var(--margin)]"
            />

            <header className="border-b border-[var(--line)] pb-3 flex items-baseline justify-between gap-4">
              <input
                type="text"
                data-testid="page-title-input"
                aria-label="Page title"
                value={activePage.title}
                onChange={(event) => updateTitle(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    useEditorUiStore
                      .getState()
                      .activeEditor?.commands.focus('start');
                  }
                }}
                placeholder="Untitled"
                className="flex-1 min-w-0 bg-transparent border-0 p-0 text-[30px] leading-[1.2] font-semibold text-[var(--text)] placeholder:text-[var(--text-faint)] focus:outline-none"
              />

              <div className="flex items-center gap-3 shrink-0 text-[12px] text-[var(--text-muted)]">
                <span data-testid="page-date">{formattedDate}</span>

                {activeNotebook !== null && (
                  <label className="flex items-center gap-1.5">
                    <span className="text-[var(--text-faint)]">Rule</span>
                    <select
                      data-testid="rule-spacing-select"
                      aria-label="Notebook rule spacing"
                      value={ruleSpacing}
                      onChange={(event) => {
                        const next = Number(event.target.value);
                        if (Number.isFinite(next)) {
                          void setNotebookRuleSpacing(activeNotebook.id, next);
                        }
                      }}
                      className="px-1.5 py-0.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] text-[var(--text-muted)]"
                    >
                      {RULE_SPACING_OPTIONS.map((spacing) => (
                        <option key={spacing} value={spacing}>
                          {spacing} px
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <button
                  type="button"
                  data-testid="zoom-indicator"
                  onClick={zoomReset}
                  title="Reset zoom (Ctrl+0)"
                  style={{ fontFamily: 'var(--font-code)' }}
                  className="px-1.5 py-0.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-raised)] text-[11px] text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  {Math.round(zoom * 100)}%
                </button>
              </div>
            </header>

            <div
              data-testid="register-ruled-body"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(to bottom, transparent 0, transparent calc(var(--rule-spacing) - 1px), var(--rule) calc(var(--rule-spacing) - 1px), var(--rule) var(--rule-spacing))',
              }}
              className="w-full"
            >
              <SumiEditor
                key={activePage.id}
                pageId={activePage.id}
                docJson={activePage.docJson}
                onDocChange={updateDocJson}
                onEditorReady={setActiveEditor}
              />
            </div>
          </article>
        )}
      </div>

      {chordState !== null && (
        <div
          data-testid="chord-indicator-pill"
          style={{ fontFamily: 'var(--font-code)' }}
          className="fixed bottom-4 right-4 z-40 px-3 py-1.5 rounded-[6px] border border-[var(--accent)] bg-[var(--bg-raised)] text-[12px] text-[var(--text)]"
        >
          {chordState} → K Key · C Complexity · E Edge · M Mistake · N Note ·
          Esc Cancel
        </div>
      )}
    </div>
  );
}
