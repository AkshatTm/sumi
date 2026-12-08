import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { listVersions } from '../ipc/client';
import type { PageVersionSummary } from '../ipc/types';
import { usePageStore } from '../stores/pageStore';

export interface HistoryModalProps {
  open: boolean;
  onClose: () => void;
}

function formatVersionTime(timestamp: number): string {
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
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function HistoryModal({ open, onClose }: HistoryModalProps) {
  const activePageId = usePageStore((state) => state.activePage?.id ?? null);
  const createCheckpoint = usePageStore((state) => state.createCheckpoint);
  const restorePageVersion = usePageStore((state) => state.restorePageVersion);

  const [versions, setVersions] = useState<PageVersionSummary[]>([]);
  const [labelDraft, setLabelDraft] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [confirmingId, setConfirmingId] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const refreshVersions = useCallback(async (pageId: string) => {
    setLoading(true);
    try {
      const list = await listVersions(pageId);
      setVersions(list);
      setSelectedId((current) =>
        current !== null && list.some((ver) => ver.id === current)
          ? current
          : (list[0]?.id ?? null),
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open || !activePageId) {
      setLabelDraft('');
      setVersions([]);
      setSelectedId(null);
      setConfirmingId(null);
      setLoading(false);
      return;
    }
    void refreshVersions(activePageId);
    inputRef.current?.focus();
  }, [open, activePageId, refreshVersions]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (confirmingId !== null) {
        setConfirmingId(null);
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, onClose, confirmingId]);

  const handleSaveCheckpoint = async () => {
    if (!activePageId || busy) {
      return;
    }
    setBusy(true);
    try {
      const clean = labelDraft.trim();
      await createCheckpoint(clean.length > 0 ? clean : undefined);
      setLabelDraft('');
      await refreshVersions(activePageId);
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async (versionId: number) => {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      await restorePageVersion(versionId);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const selectedVersion = versions.find((ver) => ver.id === selectedId) ?? null;

  const moveSelection = (delta: number) => {
    if (versions.length === 0) {
      return;
    }
    const currentIndex = versions.findIndex((ver) => ver.id === selectedId);
    const nextIndex = Math.min(
      versions.length - 1,
      Math.max(0, Math.max(currentIndex, 0) + delta),
    );
    setSelectedId(versions[nextIndex]?.id ?? null);
    setConfirmingId(null);
  };

  const handleDialogKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveSelection(1);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveSelection(-1);
      return;
    }
    const target = event.target as HTMLElement;
    if (
      event.key === 'Enter' &&
      target.tagName !== 'INPUT' &&
      target.tagName !== 'BUTTON' &&
      selectedVersion
    ) {
      event.preventDefault();
      if (confirmingId === selectedVersion.id) {
        void handleRestore(selectedVersion.id);
      } else {
        setConfirmingId(selectedVersion.id);
      }
    }
  };

  if (!open) {
    return null;
  }

  return (
    <div
      data-testid="history-modal-backdrop"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[20vh]"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close version history"
        onClick={onClose}
        className="fixed inset-0 border-0 p-0 bg-[rgba(14,15,17,0.72)] cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Version history"
        data-testid="history-modal"
        tabIndex={-1}
        onKeyDown={handleDialogKeyDown}
        style={{ width: '560px', maxWidth: 'calc(100vw - 32px)' }}
        className="relative z-10 rounded-[8px] border border-[var(--line)] bg-[var(--bg-raised)] text-[var(--text)] overflow-hidden focus:outline-none"
      >
        <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between gap-2">
          <h2 className="m-0 text-[14px] font-semibold text-[var(--text)]">
            Version History
          </h2>
          <span className="text-[12px] text-[var(--text-faint)]">
            Up to 50 auto versions kept
          </span>
        </div>

        <div className="px-3 py-2.5 border-b border-[var(--line)] flex items-center gap-2">
          <input
            ref={inputRef}
            type="text"
            data-testid="history-checkpoint-name-input"
            value={labelDraft}
            onChange={(event) => setLabelDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void handleSaveCheckpoint();
              }
            }}
            placeholder="Checkpoint name (optional)…"
            className="flex-1 min-w-0 px-2.5 py-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-code)] text-[13px] text-[var(--text)] placeholder:text-[var(--text-faint)] focus:outline-none focus:border-[var(--accent)]"
          />
          <button
            type="button"
            data-testid="history-save-checkpoint-btn"
            disabled={busy || !activePageId}
            onClick={() => void handleSaveCheckpoint()}
            className="shrink-0 px-3 py-1 rounded-[4px] border border-[var(--accent)] bg-[var(--bg-page)] text-[12px] text-[var(--accent)] hover:text-[var(--text)] disabled:opacity-50 cursor-pointer"
          >
            Save checkpoint
          </button>
        </div>

        <div
          data-testid="history-version-list"
          className="max-h-[340px] overflow-y-auto p-2 flex flex-col gap-1"
        >
          {loading ? (
            <div className="px-3 py-6 text-center text-[13px] text-[var(--text-muted)]">
              Loading versions…
            </div>
          ) : versions.length === 0 ? (
            <div className="px-3 py-6 text-center text-[13px] text-[var(--text-muted)]">
              No saved versions yet. Press Ctrl+S or save a checkpoint above.
            </div>
          ) : (
            versions.map((ver) => {
              const selected = ver.id === selectedId;
              const confirming = ver.id === confirmingId;
              return (
                <div
                  key={ver.id}
                  data-testid={`history-version-${ver.id}`}
                  aria-current={selected ? 'true' : undefined}
                  className={`px-2.5 py-2 rounded-[4px] border bg-[var(--bg-page)] flex items-center justify-between gap-3 ${
                    selected ? 'border-[var(--accent)]' : 'border-[var(--line)]'
                  }`}
                >
                  <button
                    type="button"
                    data-testid={`history-select-btn-${ver.id}`}
                    onClick={() => {
                      setSelectedId(ver.id);
                      setConfirmingId(null);
                    }}
                    className="min-w-0 flex flex-1 flex-col items-start gap-0.5 border-0 bg-transparent p-0 text-left cursor-pointer"
                  >
                    <span className="text-[13px] text-[var(--text)] truncate">
                      {ver.label ?? 'Snapshot'}
                    </span>
                    <span
                      style={{ fontFamily: 'var(--font-code)' }}
                      className="text-[12px] text-[var(--text-faint)]"
                    >
                      rev {ver.rev} · {formatVersionTime(ver.createdAt)}
                    </span>
                  </button>
                  {confirming ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[12px] text-[var(--text-muted)]">
                        Replace current page?
                      </span>
                      <button
                        type="button"
                        data-testid={`history-restore-confirm-btn-${ver.id}`}
                        disabled={busy}
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleRestore(ver.id);
                        }}
                        className="shrink-0 px-2.5 py-1 rounded-[4px] border border-[var(--accent)] bg-[var(--bg-raised)] text-[12px] text-[var(--accent)] hover:text-[var(--text)] disabled:opacity-50 cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        data-testid={`history-restore-cancel-btn-${ver.id}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          setConfirmingId(null);
                        }}
                        className="shrink-0 px-2.5 py-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] text-[var(--text)] hover:border-[var(--accent)] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      data-testid={`history-restore-btn-${ver.id}`}
                      disabled={busy}
                      onClick={(event) => {
                        event.stopPropagation();
                        setSelectedId(ver.id);
                        setConfirmingId(ver.id);
                      }}
                      className="shrink-0 px-2.5 py-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] text-[var(--accent)] hover:border-[var(--accent)] disabled:opacity-50 cursor-pointer"
                    >
                      Restore
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div
          data-testid="history-preview"
          className="px-4 py-2.5 border-t border-[var(--line)] flex items-center justify-between gap-3 text-[12px] text-[var(--text-muted)]"
        >
          {selectedVersion ? (
            <>
              <span className="truncate">
                Selected: {selectedVersion.label ?? 'Snapshot'} (rev{' '}
                {selectedVersion.rev},{' '}
                {formatVersionTime(selectedVersion.createdAt)})
              </span>
              <span className="shrink-0 text-[var(--text-faint)]">
                Up/Down to browse, Enter to restore, Esc to close
              </span>
            </>
          ) : (
            <span>Select a version to restore it.</span>
          )}
        </div>
      </div>
    </div>
  );
}
