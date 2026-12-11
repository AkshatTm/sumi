import { documentDir } from '@tauri-apps/api/path';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { useEffect, useRef, useState } from 'react';
import {
  type ExportFormat,
  type ExportScope,
  exportNotebookMarkdown,
  exportNotebookPdf,
  exportPageMarkdown,
  exportPagePdf,
} from '../ipc/exportClient';
import { CloseIcon, ExportIcon } from '../theme/icons';
import { AtelierModal } from './AtelierModal';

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
  `px-3 py-1 rounded-[6px] border text-[12px] cursor-pointer transition-[transform,color,background-color,border-color] duration-[140ms] active:scale-[0.98] disabled:opacity-40 disabled:cursor-default ${
    selected
      ? 'border-[var(--accent)] text-[var(--text)] bg-[var(--accent-subtle)] font-medium'
      : 'border-[var(--line)] text-[var(--text-muted)] bg-[var(--bg-page)] hover:text-[var(--text)] hover:border-[var(--line-strong)]'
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

  const targetAvailable =
    scope === 'page' ? pageId !== null : notebookId !== null;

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
      if (format === 'pdf' && scope === 'notebook' && notebookId !== null) {
        setResultPath(await exportNotebookPdf(notebookId, target));
      } else if (format === 'pdf' && pageId !== null) {
        setResultPath(await exportPagePdf(pageId, target));
      } else if (scope === 'notebook' && notebookId !== null) {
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
    <AtelierModal
      open={open}
      onClose={onClose}
      ariaLabel="Export"
      testId="export-dialog"
      backdropTestId="export-dialog-backdrop"
      width="520px"
      topOffset="pt-[18vh]"
      closeLabel="Close export"
    >
      <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ExportIcon size={15} className="text-[var(--text-muted)]" />
          <h2 className="m-0 text-[14px] font-semibold tracking-[-0.01em] text-[var(--text)]">
            Export
          </h2>
        </div>
        <button
          type="button"
          aria-label="Close export"
          onClick={onClose}
          className="w-[26px] h-[26px] flex items-center justify-center rounded-[6px] border border-[var(--line)] bg-[var(--bg-page)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--line-strong)] active:scale-[0.96] cursor-pointer transition-[transform,color,background-color,border-color] duration-[140ms]"
        >
          <CloseIcon size={14} />
        </button>
      </div>

      <div className="px-4 py-3.5 flex flex-col gap-3">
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
            aria-pressed={scope === 'page'}
            disabled={pageId === null}
            onClick={() => setScope('page')}
            className={choiceClass(scope === 'page')}
          >
            This page
          </button>
          <button
            type="button"
            data-testid="export-scope-notebook"
            aria-pressed={scope === 'notebook'}
            disabled={notebookId === null}
            onClick={() => setScope('notebook')}
            className={choiceClass(scope === 'notebook')}
          >
            Whole notebook
          </button>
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
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-code)] text-[13px] text-[var(--text)] placeholder:text-[var(--text-faint)] focus:outline-none focus:border-[var(--accent)]"
          />
          <button
            type="button"
            data-testid="export-browse-btn"
            onClick={() => void handleBrowse()}
            className="shrink-0 px-3 py-1.5 rounded-[6px] border border-[var(--line-strong)] bg-[var(--bg-page)] text-[12px] text-[var(--text)] hover:border-[var(--accent)] active:scale-[0.98] cursor-pointer transition-[transform,border-color] duration-[140ms]"
          >
            Browse
          </button>
        </div>

        {resultPath !== null ? (
          <div
            role="status"
            data-testid="export-result"
            style={{ fontFamily: 'var(--font-code)' }}
            className="px-2.5 py-2 rounded-[6px] border border-[var(--line)] bg-[var(--bg-page)] text-[12px] text-[var(--saved)] break-all"
          >
            Exported to {resultPath}
          </div>
        ) : null}
        {error !== null ? (
          <div
            role="alert"
            data-testid="export-error"
            className="px-2.5 py-2 rounded-[6px] border border-[var(--ink-red)] bg-[var(--bg-page)] text-[12px] text-[var(--ink-red)] break-words"
          >
            {error}
          </div>
        ) : null}
      </div>

      <div className="px-4 py-3 border-t border-[var(--line)] bg-[var(--bg-page)] flex items-center justify-end gap-2">
        <button
          type="button"
          data-testid="export-close-btn"
          onClick={onClose}
          className="px-3 py-1.5 rounded-[6px] border border-[var(--line-strong)] bg-[var(--bg-raised)] text-[12px] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--accent)] active:scale-[0.98] cursor-pointer transition-[transform,color,background-color,border-color] duration-[140ms]"
        >
          Close
        </button>
        <button
          type="button"
          data-testid="export-run-btn"
          disabled={busy || destDir.trim().length === 0 || !targetAvailable}
          onClick={() => void handleExport()}
          className="px-3.5 py-1.5 rounded-[6px] border border-transparent bg-[var(--accent)] text-[12px] font-medium text-[#0F1013] hover:bg-[var(--accent-hover)] active:scale-[0.98] disabled:opacity-45 cursor-pointer transition-[transform,background-color] duration-[140ms]"
        >
          {busy ? 'Exporting…' : 'Export'}
        </button>
      </div>
    </AtelierModal>
  );
}
