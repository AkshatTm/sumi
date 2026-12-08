import { useEffect, useRef, useState } from 'react';
import {
  applyNotebookFonts,
  availablePageFonts,
  CODE_FONTS,
  DEFAULT_CODE_FONT,
  DEFAULT_PAGE_FONT,
  type FontOption,
  type NotebookFontChoice,
} from '../fonts';
import { getNotebookFonts, setNotebookFonts } from '../ipc/client';

export interface NotebookSettingsProps {
  open: boolean;
  onClose: () => void;
  notebookId: string | null;
}

const DEFAULT_CHOICE: NotebookFontChoice = {
  fontFamily: DEFAULT_PAGE_FONT,
  codeFont: DEFAULT_CODE_FONT,
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function useNotebookFonts(notebookId: string | null): void {
  useEffect(() => {
    if (notebookId === null) {
      applyNotebookFonts(DEFAULT_CHOICE);
      return;
    }
    let cancelled = false;
    getNotebookFonts(notebookId)
      .then((fonts) => {
        if (!cancelled) {
          applyNotebookFonts(fonts);
        }
      })
      .catch(() => {
        if (!cancelled) {
          applyNotebookFonts(DEFAULT_CHOICE);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [notebookId]);
}

interface FontSelectProps {
  label: string;
  testId: string;
  value: string;
  options: readonly FontOption[];
  disabled: boolean;
  onChange: (value: string) => void;
}

function FontSelect({
  label,
  testId,
  value,
  options,
  disabled,
  onChange,
}: FontSelectProps) {
  const selected = options.find((option) => option.id === value);
  return (
    <label className="flex items-center gap-2 text-[12px] text-[var(--text-muted)]">
      <span className="w-[72px]">{label}</span>
      <select
        data-testid={testId}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        style={{ fontFamily: selected?.stack }}
        className="flex-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-page)] px-2 py-1 text-[13px] text-[var(--text)]"
      >
        {options.map((option) => (
          <option
            key={option.id}
            value={option.id}
            style={{ fontFamily: option.stack }}
          >
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function NotebookSettings({
  open,
  onClose,
  notebookId,
}: NotebookSettingsProps) {
  const [choice, setChoice] = useState<NotebookFontChoice>(DEFAULT_CHOICE);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const doneRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open || notebookId === null) {
      return;
    }
    let cancelled = false;
    setError(null);
    getNotebookFonts(notebookId)
      .then((fonts) => {
        if (!cancelled) {
          setChoice(fonts);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(errorMessage(err));
        }
      });
    doneRef.current?.focus();
    return () => {
      cancelled = true;
    };
  }, [open, notebookId]);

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

  if (!open) {
    return null;
  }

  const save = async (next: NotebookFontChoice) => {
    if (notebookId === null) {
      return;
    }
    setChoice(next);
    applyNotebookFonts(next);
    setBusy(true);
    setError(null);
    try {
      const saved = await setNotebookFonts(
        notebookId,
        next.fontFamily,
        next.codeFont,
      );
      applyNotebookFonts(saved);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const disabled = notebookId === null || busy;

  return (
    <div
      data-testid="notebook-settings-backdrop"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[20vh]"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close notebook settings"
        onClick={onClose}
        className="fixed inset-0 border-0 p-0 bg-[rgba(14,15,17,0.72)] cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Notebook settings"
        data-testid="notebook-settings"
        style={{ width: '440px', maxWidth: 'calc(100vw - 32px)' }}
        className="relative z-10 rounded-[8px] border border-[var(--line)] bg-[var(--bg-raised)] p-4 text-[var(--text)]"
      >
        <h2 className="m-0 mb-3 text-[14px] font-semibold">Notebook fonts</h2>
        <div className="flex flex-col gap-3">
          <FontSelect
            label="Page font"
            testId="notebook-page-font"
            value={choice.fontFamily}
            options={availablePageFonts()}
            disabled={disabled}
            onChange={(fontFamily) => save({ ...choice, fontFamily })}
          />
          <FontSelect
            label="Code font"
            testId="notebook-code-font"
            value={choice.codeFont}
            options={CODE_FONTS}
            disabled={disabled}
            onChange={(codeFont) => save({ ...choice, codeFont })}
          />
          {error !== null && (
            <p
              role="alert"
              data-testid="notebook-settings-error"
              className="m-0 text-[12px] text-[var(--danger,#e5484d)]"
            >
              {error}
            </p>
          )}
          <div className="flex justify-end">
            <button
              ref={doneRef}
              type="button"
              onClick={onClose}
              className="px-3 py-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] text-[var(--text)] cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
