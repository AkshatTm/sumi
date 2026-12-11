import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { getVersionSnapshot, listVersions } from '../ipc/client';
import type { PageVersionSnapshot, PageVersionSummary } from '../ipc/types';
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

interface PreviewAttrs {
  level?: number;
  language?: string;
  kind?: string;
  summary?: string;
  checked?: boolean;
  recognizedText?: string | null;
}

interface PreviewNode {
  type?: string;
  text?: string;
  attrs?: PreviewAttrs;
  content?: PreviewNode[];
}

function parseDocNodes(docJson: string): PreviewNode[] {
  if (docJson.trim().length === 0) {
    return [];
  }
  try {
    const parsed = JSON.parse(docJson) as unknown;
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      Array.isArray((parsed as { content?: unknown }).content)
    ) {
      return (parsed as { content: PreviewNode[] }).content;
    }
    return [];
  } catch {
    return [];
  }
}

function extractPlainText(node: PreviewNode): string {
  if (node.type === 'text') {
    return typeof node.text === 'string' ? node.text : '';
  }
  if (!Array.isArray(node.content)) {
    return '';
  }
  return node.content.map(extractPlainText).join('');
}

function renderInlineNodes(
  nodes: PreviewNode[] | undefined,
  keyPrefix: string,
): ReactNode {
  if (!nodes || nodes.length === 0) {
    return null;
  }
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-i-${index}`;
    if (node.type === 'text') {
      return <span key={key}>{node.text ?? ''}</span>;
    }
    if (node.type === 'inkWord') {
      const label =
        typeof node.attrs?.recognizedText === 'string' &&
        node.attrs.recognizedText.length > 0
          ? node.attrs.recognizedText
          : '[ink]';
      return (
        <span
          key={key}
          className="inline-block mr-1 text-[var(--accent)] italic"
        >
          {label}
        </span>
      );
    }
    if (Array.isArray(node.content)) {
      return <span key={key}>{renderInlineNodes(node.content, key)}</span>;
    }
    return null;
  });
}

function paragraphSizeClass(level: number | undefined): string {
  switch (level) {
    case 0:
      return 'text-[12px] text-[var(--text-muted)]';
    case 2:
      return 'text-[15px] font-semibold text-[var(--text)]';
    case 3:
      return 'text-[17px] font-semibold text-[var(--text)]';
    default:
      return 'text-[13px] text-[var(--text)]';
  }
}

function renderPreviewBlocks(
  nodes: PreviewNode[] | undefined,
  keyPrefix: string,
): ReactNode {
  if (!nodes || nodes.length === 0) {
    return null;
  }
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-b-${index}`;
    switch (node.type) {
      case 'paragraph': {
        const inline = renderInlineNodes(node.content, key);
        const hasInline =
          Array.isArray(node.content) && node.content.length > 0;
        return (
          <p
            key={key}
            className={`m-0 leading-relaxed ${paragraphSizeClass(node.attrs?.level)}`}
          >
            {hasInline ? inline : '\u00a0'}
          </p>
        );
      }
      case 'codeBlock':
        return (
          <pre
            key={key}
            style={{ fontFamily: 'var(--font-code)' }}
            className="m-0 p-2 rounded-[4px] border border-[var(--line)] bg-[var(--bg-code)] text-[12px] text-[var(--text)] overflow-x-auto whitespace-pre-wrap"
          >
            {extractPlainText(node)}
          </pre>
        );
      case 'callout':
        return (
          <div
            key={key}
            className="px-2.5 py-1.5 rounded-[4px] border-l-2 border-[var(--accent)] bg-[var(--bg-raised)] flex flex-col gap-1"
          >
            <span className="text-[12px] font-semibold uppercase text-[var(--text-muted)]">
              {typeof node.attrs?.kind === 'string' ? node.attrs.kind : 'Note'}
            </span>
            {renderPreviewBlocks(node.content, key)}
          </div>
        );
      case 'toggle':
        return (
          <div
            key={key}
            className="px-2.5 py-1.5 rounded-[4px] border border-[var(--line)] bg-[var(--bg-raised)] flex flex-col gap-1"
          >
            <span className="text-[12px] font-semibold text-[var(--text)]">
              ▸{' '}
              {typeof node.attrs?.summary === 'string'
                ? node.attrs.summary
                : 'Toggle'}
            </span>
            {renderPreviewBlocks(node.content, key)}
          </div>
        );
      case 'todoItem': {
        const checked = node.attrs?.checked === true;
        return (
          <div
            key={key}
            className="flex items-start gap-2 text-[13px] text-[var(--text)]"
          >
            <span aria-hidden="true" className="shrink-0 tabular-nums">
              {checked ? '☑' : '☐'}
            </span>
            <span
              className={checked ? 'line-through text-[var(--text-muted)]' : ''}
            >
              {renderInlineNodes(node.content, key)}
            </span>
          </div>
        );
      }
      case 'divider':
        return (
          <hr
            key={key}
            className="my-1 border-0 border-t border-[var(--line)]"
          />
        );
      case 'image':
        return (
          <div
            key={key}
            className="text-[12px] text-[var(--text-muted)] italic"
          >
            [Image]
          </div>
        );
      case 'sketch':
        return (
          <div
            key={key}
            className="text-[12px] text-[var(--text-muted)] italic"
          >
            [Sketch]
          </div>
        );
      default: {
        if (Array.isArray(node.content)) {
          return (
            <div key={key} className="flex flex-col gap-1">
              {renderPreviewBlocks(node.content, key)}
            </div>
          );
        }
        const text = extractPlainText(node);
        return text.length > 0 ? (
          <p key={key} className="m-0 text-[13px] text-[var(--text)]">
            {text}
          </p>
        ) : null;
      }
    }
  });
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
  const [snapshot, setSnapshot] = useState<PageVersionSnapshot | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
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
      setSnapshot(null);
      setPreviewLoading(false);
      setLoading(false);
      return;
    }
    void refreshVersions(activePageId);
    inputRef.current?.focus();
  }, [open, activePageId, refreshVersions]);

  useEffect(() => {
    if (!open || selectedId === null) {
      setSnapshot(null);
      setPreviewLoading(false);
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    void getVersionSnapshot(selectedId)
      .then((nextSnapshot) => {
        if (!cancelled) {
          setSnapshot(nextSnapshot);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSnapshot(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setPreviewLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, selectedId]);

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
        style={{ width: '760px', maxWidth: 'calc(100vw - 32px)' }}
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

        <div className="grid grid-cols-1 md:grid-cols-[270px_1fr] h-[360px]">
          <div
            data-testid="history-version-list"
            className="overflow-y-auto p-2 border-b md:border-b-0 md:border-r border-[var(--line)] flex flex-col gap-1"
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
                    className={`px-2.5 py-2 rounded-[4px] border bg-[var(--bg-page)] flex items-center justify-between gap-2 ${
                      selected
                        ? 'border-[var(--accent)]'
                        : 'border-[var(--line)]'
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
                      <span className="text-[13px] text-[var(--text)] truncate w-full">
                        {ver.label ?? 'Snapshot'}
                      </span>
                      <span
                        style={{ fontFamily: 'var(--font-code)' }}
                        className="text-[12px] text-[var(--text-faint)] tabular-nums"
                      >
                        rev {ver.rev} · {formatVersionTime(ver.createdAt)}
                      </span>
                    </button>
                    {confirming ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="sr-only">Replace current page?</span>
                        <button
                          type="button"
                          data-testid={`history-restore-confirm-btn-${ver.id}`}
                          disabled={busy}
                          onClick={(event) => {
                            event.stopPropagation();
                            void handleRestore(ver.id);
                          }}
                          className="shrink-0 px-2 py-1 rounded-[4px] border border-[var(--accent)] bg-[var(--bg-raised)] text-[12px] text-[var(--accent)] hover:text-[var(--text)] disabled:opacity-50 cursor-pointer"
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
                          className="shrink-0 px-2 py-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] text-[var(--text)] hover:border-[var(--accent)] cursor-pointer"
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
            className="overflow-y-auto p-3 bg-[var(--bg-page)] flex flex-col gap-3 min-w-0"
          >
            {selectedVersion === null ? (
              <div className="py-8 text-center text-[13px] text-[var(--text-muted)]">
                Select a version to preview and restore it.
              </div>
            ) : previewLoading ? (
              <div className="py-8 text-center text-[13px] text-[var(--text-muted)]">
                Loading preview…
              </div>
            ) : snapshot !== null ? (
              <>
                <div className="pb-2 border-b border-[var(--line)] flex flex-col gap-1">
                  <h3 className="m-0 text-[14px] font-semibold text-[var(--text)] truncate">
                    {snapshot.title || 'Untitled'}
                  </h3>
                  <div
                    style={{ fontFamily: 'var(--font-code)' }}
                    className="text-[12px] text-[var(--text-faint)] tabular-nums flex flex-wrap gap-x-2"
                  >
                    <span>rev {snapshot.rev}</span>
                    <span>·</span>
                    <span>{formatVersionTime(snapshot.createdAt)}</span>
                    <span>·</span>
                    <span>{snapshot.inkWordCount} ink</span>
                    <span>·</span>
                    <span>
                      {snapshot.sketchCount}{' '}
                      {snapshot.sketchCount === 1 ? 'sketch' : 'sketches'}
                    </span>
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  {(() => {
                    const blocks = parseDocNodes(snapshot.docJson);
                    return blocks.length > 0 ? (
                      renderPreviewBlocks(blocks, String(snapshot.id))
                    ) : (
                      <span className="text-[12px] text-[var(--text-muted)]">
                        Empty page
                      </span>
                    );
                  })()}
                </div>
              </>
            ) : (
              <div className="text-[12px] text-[var(--text-muted)]">
                Selected: {selectedVersion.label ?? 'Snapshot'} (rev{' '}
                {selectedVersion.rev},{' '}
                {formatVersionTime(selectedVersion.createdAt)})
              </div>
            )}
          </div>
        </div>

        <div className="px-4 py-2 border-t border-[var(--line)] flex items-center justify-between gap-3 text-[12px] text-[var(--text-faint)]">
          <span>
            {selectedVersion
              ? `Selected: ${selectedVersion.label ?? 'Snapshot'} (rev ${selectedVersion.rev})`
              : 'Select a version to restore it.'}
          </span>
          <span className="shrink-0">
            Up/Down to browse, Enter to restore, Esc to close
          </span>
        </div>
      </div>
    </div>
  );
}
