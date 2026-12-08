import { useCallback, useEffect, useRef, useState } from 'react';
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
  const inputRef = useRef<HTMLInputElement | null>(null);

  const refreshVersions = useCallback(async (pageId: string) => {
    setLoading(true);
    try {
      const list = await listVersions(pageId);
      setVersions(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open || !activePageId) {
      setLabelDraft('');
      setVersions([]);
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
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, onClose]);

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
        style={{ width: '560px', maxWidth: 'calc(100vw - 32px)' }}
        className="relative z-10 rounded-[8px] border border-[var(--line)] bg-[var(--bg-raised)] text-[var(--text)] overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between gap-2">
          <h2 className="m-0 text-[14px] font-semibold text-[var(--text)]">
            Version History
          </h2>
          <span className="text-[11px] text-[var(--text-faint)]">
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
            className="flex-1 min-w-0 px-2.5 py-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-code)] text-[13px] text-[var(--text)] placeholder:text-[var(--text-faint)] focus:outline-none focus:border-[var(--accent)]"
          />
          <button
            type="button"
            data-testid="history-save-checkpoint-btn"
            disabled={busy || !activePageId}
            onClick={() => void handleSaveCheckpoint()}
            className="shrink-0 px-3 py-1 rounded-[6px] border border-[var(--accent)] bg-[var(--bg-page)] text-[12px] text-[var(--accent)] hover:text-[var(--text)] disabled:opacity-50 cursor-pointer"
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
            versions.map((ver) => (
              <div
                key={ver.id}
                data-testid={`history-version-${ver.id}`}
                className="px-2.5 py-2 rounded-[6px] border border-[var(--line)] bg-[var(--bg-page)] flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex flex-col gap-0.5">
                  <span className="text-[13px] text-[var(--text)] truncate">
                    {ver.label ?? 'Snapshot'}
                  </span>
                  <span
                    style={{ fontFamily: 'var(--font-code)' }}
                    className="text-[11px] text-[var(--text-faint)]"
                  >
                    rev {ver.rev} · {formatVersionTime(ver.createdAt)}
                  </span>
                </div>
                <button
                  type="button"
                  data-testid={`history-restore-btn-${ver.id}`}
                  disabled={busy}
                  onClick={() => void handleRestore(ver.id)}
                  className="shrink-0 px-2.5 py-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] text-[var(--accent)] hover:border-[var(--accent)] disabled:opacity-50 cursor-pointer"
                >
                  Restore
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
