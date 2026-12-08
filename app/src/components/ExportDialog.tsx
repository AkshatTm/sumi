import { documentDir } from '@tauri-apps/api/path';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { useEffect, useRef, useState } from 'react';
import {
  type ExportFormat,
  type ExportScope,
  exportNotebookMarkdown,
  exportPageMarkdown,
  exportPagePdf,
} from '../ipc/exportClient';

export interface ExportDialogProps {
  open: boolean;
  onClose: () => void;
  pageId: string | null;
  notebookId: string | null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const choiceClass = (selected: boolean) =>
  `px-3 py-1 rounded-[4px] border text-[12px] cursor-pointer disabled:opacity-40 disabled:cursor-default ${
    selected
      ? 'border-[var(--accent)] text-[var(--accent)] bg-[var(--bg-page)]'
      : 'border-[var(--line)] text-[var(--text-muted)] bg-[var(--bg-raised)]'
  }`;

export function ExportDialog({
  open,
  onClose,
  pageId,
  notebookId,
}: ExportDialogProps) {
  const [format, setFormat] = useState<ExportFormat>('markdown');
  const [scope, setScope] = useState<ExportScope>('page');
  const [destDir, setDestDir] = useState('');
  const [busy, setBusy] = useState(false);
  const [resultPath, setResultPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const pdfOnlyPages = format === 'pdf';
  const effectiveScope: ExportScope = pdfOnlyPages ? 'page' : scope;
  const targetAvailable =
    effectiveScope === 'page' ? pageId !== null : notebookId !== null;

  useEffect(() => {
    if (!open) {
      return;
    }
    setResultPath(null);
    setError(null);
    setScope(pageId === null && notebookId !== null ? 'notebook' : 'page');
    inputRef.current?.focus();
    if (destDir.length === 0) {
      documentDir()
        .then((dir) =>
          setDestDir((current) => (current.length > 0 ? current : dir)),
        )
        .catch(() => undefined);
    }
  }, [open, pageId, notebookId, destDir.length]);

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

  const handleBrowse = async () => {
    try {
      const picked = await openDialog({ directory: true, multiple: false });
      if (typeof picked === 'string') {
        setDestDir(picked);
      }
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handleExport = async () => {
    const target = destDir.trim();
    if (busy || target.length === 0 || !targetAvailable) {
      return;
    }
    setBusy(true);
    setError(null);
    setResultPath(null);
    try {
      if (format === 'pdf' && pageId !== null) {
        setResultPath(await exportPagePdf(pageId, target));
      } else if (effectiveScope === 'notebook' && notebookId !== null) {
        setResultPath(await exportNotebookMarkdown(notebookId, target));
      } else if (pageId !== null) {
        setResultPath(await exportPageMarkdown(pageId, target));
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return null;
  }

  return (
    <div
      data-testid="export-dialog-backdrop"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[20vh]"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close export"
        onClick={onClose}
        className="fixed inset-0 border-0 p-0 bg-[rgba(14,15,17,0.72)] cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Export"
        data-testid="export-dialog"
        style={{ width: '520px', maxWidth: 'calc(100vw - 32px)' }}
        className="relative z-10 rounded-[8px] border border-[var(--line)] bg-[var(--bg-raised)] text-[var(--text)] overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between gap-2">
          <h2 className="m-0 text-[14px] font-semibold text-[var(--text)]">
            Export
          </h2>
          <span className="text-[11px] text-[var(--text-faint)]">
            Markdown + SVG, or PDF
          </span>
        </div>

        <div className="px-4 py-3 flex flex-col gap-3">
          <fieldset className="m-0 p-0 border-0 flex items-center gap-2">
            <legend className="sr-only">Format</legend>
            <span className="w-[52px] text-[12px] text-[var(--text-muted)]">
              Format
            </span>
            <button
              type="button"
              data-testid="export-format-markdown"
              aria-pressed={format === 'markdown'}
              onClick={() => setFormat('markdown')}
              className={choiceClass(format === 'markdown')}
            >
              Markdown
            </button>
            <button
              type="button"
              data-testid="export-format-pdf"
              aria-pressed={format === 'pdf'}
              onClick={() => setFormat('pdf')}
              className={choiceClass(format === 'pdf')}
            >
              PDF
            </button>
          </fieldset>

          <fieldset className="m-0 p-0 border-0 flex items-center gap-2">
            <legend className="sr-only">Scope</legend>
            <span className="w-[52px] text-[12px] text-[var(--text-muted)]">
              Scope
            </span>
            <button
              type="button"
              data-testid="export-scope-page"
              aria-pressed={effectiveScope === 'page'}
              disabled={pageId === null}
              onClick={() => setScope('page')}
              className={choiceClass(effectiveScope === 'page')}
            >
              This page
            </button>
            <button
              type="button"
              data-testid="export-scope-notebook"
              aria-pressed={effectiveScope === 'notebook'}
              disabled={notebookId === null || pdfOnlyPages}
              onClick={() => setScope('notebook')}
              className={choiceClass(effectiveScope === 'notebook')}
            >
              Whole notebook
            </button>
            {pdfOnlyPages ? (
              <span className="text-[11px] text-[var(--text-faint)]">
                PDF exports one page
              </span>
            ) : null}
          </fieldset>

          <div className="flex items-center gap-2">
            <label
              htmlFor="export-dest-input"
              className="w-[52px] text-[12px] text-[var(--text-muted)]"
            >
              Folder
            </label>
            <input
              id="export-dest-input"
              ref={inputRef}
              type="text"
              data-testid="export-dest-input"
              value={destDir}
              onChange={(event) => setDestDir(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void handleExport();
                }
              }}
              placeholder="C:\Users\you\Documents"
              className="flex-1 min-w-0 px-2.5 py-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-code)] text-[13px] text-[var(--text)] placeholder:text-[var(--text-faint)] focus:outline-none focus:border-[var(--accent)]"
            />
            <button
              type="button"
              data-testid="export-browse-btn"
              onClick={() => void handleBrowse()}
              className="shrink-0 px-3 py-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] text-[var(--text)] hover:border-[var(--accent)] cursor-pointer"
            >
              Browse
            </button>
          </div>

          {resultPath !== null ? (
            <div
              role="status"
              data-testid="export-result"
              style={{ fontFamily: 'var(--font-code)' }}
              className="text-[12px] text-[var(--text)] break-all"
            >
              Exported to {resultPath}
            </div>
          ) : null}
          {error !== null ? (
            <div
              role="alert"
              data-testid="export-error"
              className="text-[12px] text-[var(--ink-red)] break-words"
            >
              {error}
            </div>
          ) : null}
        </div>

        <div className="px-4 py-3 border-t border-[var(--line)] flex items-center justify-end gap-2">
          <button
            type="button"
            data-testid="export-close-btn"
            onClick={onClose}
            className="px-3 py-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] text-[var(--text)] hover:border-[var(--accent)] cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            data-testid="export-run-btn"
            disabled={busy || destDir.trim().length === 0 || !targetAvailable}
            onClick={() => void handleExport()}
            className="px-3 py-1 rounded-[4px] border border-[var(--accent)] bg-[var(--bg-page)] text-[12px] text-[var(--accent)] hover:text-[var(--text)] disabled:opacity-50 cursor-pointer"
          >
            {busy ? 'Exporting…' : 'Export'}
          </button>
        </div>
      </div>
    </div>
  );
}
