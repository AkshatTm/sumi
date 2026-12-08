import { useCallback, useEffect, useRef, useState } from 'react';
import { listTrash, purgeTrash, restorePage } from '../ipc/client';
import type { TrashedPage } from '../ipc/types';
import { useTreeStore } from '../stores/treeStore';

export interface TrashScreenProps {
  open: boolean;
  onClose: () => void;
  onRestored?: (pageId: string) => void;
}

type PendingConfirm = { kind: 'page'; id: string } | { kind: 'all' } | null;

function formatDeletedDate(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function formatDaysLeft(daysLeft: number): string {
  return daysLeft === 1 ? '1 day left' : `${daysLeft} days left`;
}

const secondaryButton =
  'shrink-0 px-2.5 py-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] text-[var(--text)] hover:border-[var(--accent)] disabled:opacity-50 cursor-pointer';
const accentButton =
  'shrink-0 px-2.5 py-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] text-[var(--accent)] hover:border-[var(--accent)] disabled:opacity-50 cursor-pointer';
const dangerButton =
  'shrink-0 px-2.5 py-1 rounded-[4px] border border-[var(--ink-red)] bg-[var(--bg-raised)] text-[12px] text-[var(--ink-red)] hover:text-[var(--text)] disabled:opacity-50 cursor-pointer';

export function TrashScreen({ open, onClose, onRestored }: TrashScreenProps) {
  const loadTree = useTreeStore((state) => state.loadTree);
  const [items, setItems] = useState<TrashedPage[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PendingConfirm>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await listTrash());
      setErrorText(null);
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      setItems([]);
      setPending(null);
      setErrorText(null);
      return;
    }
    void refresh();
    dialogRef.current?.focus();
  }, [open, refresh]);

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
      if (pending) {
        setPending(null);
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, onClose, pending]);

  const runAction = async (action: () => Promise<void>) => {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      await action();
      setPending(null);
      await refresh();
      await loadTree();
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = (pageId: string) =>
    runAction(async () => {
      await restorePage(pageId);
      onRestored?.(pageId);
    });

  const handlePurgeOne = (pageId: string) =>
    runAction(async () => {
      await purgeTrash(pageId);
    });

  const handleEmpty = () =>
    runAction(async () => {
      for (const item of items) {
        await purgeTrash(item.id);
      }
    });

  if (!open) {
    return null;
  }

  return (
    <div
      data-testid="trash-screen-backdrop"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[16vh]"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close trash"
        onClick={onClose}
        className="fixed inset-0 border-0 p-0 bg-[rgba(14,15,17,0.72)] cursor-default"
      />
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Trash"
        data-testid="trash-screen"
        style={{ width: '600px', maxWidth: 'calc(100vw - 32px)' }}
        className="relative z-10 rounded-[8px] border border-[var(--line)] bg-[var(--bg-raised)] text-[var(--text)] overflow-hidden focus:outline-none"
      >
        <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between gap-2">
          <div className="flex flex-col gap-0.5">
            <h2 className="m-0 text-[14px] font-semibold text-[var(--text)]">
              Trash
            </h2>
            <span className="text-[11px] text-[var(--text-faint)]">
              Deleted pages are removed permanently after 30 days
            </span>
          </div>
          {pending?.kind === 'all' ? (
            <div
              data-testid="trash-empty-confirm"
              className="flex items-center gap-2"
            >
              <span className="text-[12px] text-[var(--text-muted)]">
                Delete {items.length} {items.length === 1 ? 'page' : 'pages'}{' '}
                forever?
              </span>
              <button
                type="button"
                data-testid="trash-empty-confirm-btn"
                disabled={busy}
                onClick={() => void handleEmpty()}
                className={dangerButton}
              >
                Empty trash
              </button>
              <button
                type="button"
                data-testid="trash-empty-cancel-btn"
                onClick={() => setPending(null)}
                className={secondaryButton}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              data-testid="trash-empty-btn"
              disabled={busy || items.length === 0}
              onClick={() => setPending({ kind: 'all' })}
              className={dangerButton}
            >
              Empty trash
            </button>
          )}
        </div>

        {errorText ? (
          <div
            role="alert"
            data-testid="trash-error"
            className="px-4 py-2 text-[12px] text-[var(--ink-red)] border-b border-[var(--line)]"
          >
            {errorText}
          </div>
        ) : null}

        <div
          data-testid="trash-list"
          className="max-h-[360px] overflow-y-auto p-2 flex flex-col gap-1"
        >
          {loading && items.length === 0 ? (
            <div className="px-3 py-6 text-center text-[13px] text-[var(--text-muted)]">
              Loading trash…
            </div>
          ) : items.length === 0 ? (
            <div
              data-testid="trash-empty-state"
              className="px-3 py-6 text-center text-[13px] text-[var(--text-muted)]"
            >
              Trash is empty. Deleted pages appear here for 30 days.
            </div>
          ) : (
            items.map((item) => {
              const confirming =
                pending?.kind === 'page' && pending.id === item.id;
              return (
                <div
                  key={item.id}
                  data-testid={`trash-item-${item.id}`}
                  className="px-2.5 py-2 rounded-[4px] border border-[var(--line)] bg-[var(--bg-page)] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex flex-col gap-0.5">
                    <span className="text-[13px] text-[var(--text)] truncate">
                      {item.title.length > 0 ? item.title : 'Untitled page'}
                    </span>
                    <span
                      style={{ fontFamily: 'var(--font-code)' }}
                      className="text-[11px] text-[var(--text-faint)] truncate"
                    >
                      {item.notebookName} › {item.sectionName} · deleted{' '}
                      {formatDeletedDate(item.deletedAt)} ·{' '}
                      {formatDaysLeft(item.daysLeft)}
                    </span>
                  </div>
                  {confirming ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[12px] text-[var(--text-muted)]">
                        Delete forever?
                      </span>
                      <button
                        type="button"
                        data-testid={`trash-purge-confirm-btn-${item.id}`}
                        disabled={busy}
                        onClick={() => void handlePurgeOne(item.id)}
                        className={dangerButton}
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        data-testid={`trash-purge-cancel-btn-${item.id}`}
                        onClick={() => setPending(null)}
                        className={secondaryButton}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        data-testid={`trash-restore-btn-${item.id}`}
                        disabled={busy}
                        onClick={() => void handleRestore(item.id)}
                        className={accentButton}
                      >
                        Restore
                      </button>
                      <button
                        type="button"
                        data-testid={`trash-purge-btn-${item.id}`}
                        disabled={busy}
                        onClick={() =>
                          setPending({ kind: 'page', id: item.id })
                        }
                        className={dangerButton}
                      >
                        Delete forever
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
