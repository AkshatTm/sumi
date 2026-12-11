import { useEffect, useRef, useState } from 'react';
import { AtelierModal } from '../components/AtelierModal';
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
import { BookIcon, CloseIcon } from '../theme/icons';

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
    <label className="flex items-center gap-3 text-[12px] text-[var(--text-muted)]">
      <span className="w-[74px] shrink-0">{label}</span>
      <select
        data-testid={testId}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        style={{ fontFamily: selected?.stack }}
        className="flex-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-code)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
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
    <AtelierModal
      open={open}
      onClose={onClose}
      ariaLabel="Notebook settings"
      testId="notebook-settings"
      backdropTestId="notebook-settings-backdrop"
      width="440px"
      topOffset="pt-[18vh]"
      closeLabel="Close notebook settings"
    >
      <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BookIcon size={15} className="text-[var(--text-muted)]" />
          <h2 className="m-0 text-[14px] font-semibold tracking-[-0.01em] text-[var(--text)]">
            Notebook fonts
          </h2>
        </div>
        <button
          type="button"
          aria-label="Close notebook settings"
          onClick={onClose}
          className="w-[26px] h-[26px] flex items-center justify-center rounded-[6px] border border-[var(--line)] bg-[var(--bg-page)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--line-strong)] active:scale-[0.96] cursor-pointer transition-[transform,color,background-color,border-color] duration-[140ms]"
        >
          <CloseIcon size={14} />
        </button>
      </div>
      <div className="p-4 flex flex-col gap-3">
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
            className="m-0 text-[12px] text-[var(--ink-red)]"
          >
            {error}
          </p>
        )}
        <div className="flex justify-end pt-1">
          <button
            ref={doneRef}
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-[6px] border border-transparent bg-[var(--accent)] text-[12px] font-medium text-[#0F1013] hover:bg-[var(--accent-hover)] active:scale-[0.98] cursor-pointer transition-[transform,background-color] duration-[140ms]"
          >
            Done
          </button>
        </div>
      </div>
    </AtelierModal>
  );
}
