import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
} from 'react';
import { formatShortcutLabel } from '../settings/keymapStore';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), select:not([disabled]), input:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

export interface AtelierModalProps {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  ariaLabelledBy?: string | undefined;
  testId: string;
  backdropTestId?: string | undefined;
  width?: string | undefined;
  topOffset?: string | undefined;
  closeLabel?: string | undefined;
  allowEscape?: boolean | undefined;
  onDialogKeyDown?:
    | ((event: ReactKeyboardEvent<HTMLDivElement>) => void)
    | undefined;
  children: ReactNode;
}

export function AtelierModal({
  open,
  onClose,
  ariaLabel,
  ariaLabelledBy,
  testId,
  backdropTestId,
  width = '560px',
  topOffset = 'pt-[16vh]',
  closeLabel = 'Close dialog',
  allowEscape = true,
  onDialogKeyDown,
  children,
}: AtelierModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && allowEscape) {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }
      const container = dialogRef.current;
      if (!container) {
        return;
      }
      const nodes = Array.from(
        container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (nodes.length === 0) {
        return;
      }
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement;
      if (!container.contains(active)) {
        event.preventDefault();
        first?.focus();
        return;
      }
      if (event.shiftKey && active === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      if (previousFocus?.isConnected) {
        previousFocus.focus();
      }
    };
  }, [open, onClose, allowEscape]);

  if (!open) {
    return null;
  }

  return (
    <div
      data-testid={backdropTestId}
      className={`fixed inset-0 z-50 flex items-start justify-center ${topOffset}`}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={closeLabel}
        onClick={onClose}
        className="fixed inset-0 border-0 p-0 bg-[rgba(15,16,19,0.76)] cursor-default"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabelledBy ? undefined : ariaLabel}
        aria-labelledby={ariaLabelledBy}
        data-testid={testId}
        tabIndex={-1}
        onKeyDown={onDialogKeyDown}
        style={{ width, maxWidth: 'calc(100vw - 32px)' }}
        className="atelier-dialog-surface relative z-10 rounded-[10px] text-[var(--text)] overflow-hidden focus:outline-none"
      >
        {children}
      </div>
    </div>
  );
}

export interface AtelierKeycapProps {
  chord: string;
  accent?: boolean | undefined;
  className?: string | undefined;
}

export function AtelierKeycap({
  chord,
  accent = false,
  className = '',
}: AtelierKeycapProps) {
  const formatted = formatShortcutLabel(chord);
  return (
    <kbd
      style={{ fontFamily: 'var(--font-code)' }}
      className={`shrink-0 inline-flex items-center px-1.5 py-0.5 rounded-[5px] border border-[var(--line-strong)] bg-[var(--bg-code)] text-[11px] leading-[1.3] tabular-nums ${
        accent ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
      } ${className}`}
    >
      {formatted}
    </kbd>
  );
}
