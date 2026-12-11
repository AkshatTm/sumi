import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { COMMAND_REGISTRY } from '../app/commands';
import { setSetting } from '../ipc/client';
import {
  chordFromEvent,
  formatShortcutLabel,
  getDefaultKeymap,
  getEffectiveKeymap,
  hasAnyOverride,
  isCustomized,
  KeymapConflictError,
  rebindCommand,
  resetAllBindings,
  resetCommandBinding,
  setKeyCaptureActive,
  subscribeKeymap,
} from '../settings/keymapStore';
import {
  DEFAULT_CALIBRATION,
  SIZE_LEVEL_LABELS,
  type StrokeWidthsTuple,
  useSettingsStore,
} from '../stores/settingsStore';
import { useTreeStore } from '../stores/treeStore';

export interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  notebookId: string | null;
}

interface PendingConflict {
  commandId: string;
  chord: string;
  conflictId: string;
}

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';
const BUTTON_CLASS =
  'shrink-0 px-2.5 py-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] text-[var(--accent)] hover:border-[var(--accent)] cursor-pointer';
const INPUT_CLASS =
  'w-24 px-2 py-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-code)] text-[13px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]';

function titleOf(commandId: string): string {
  return (
    COMMAND_REGISTRY.find((cmd) => cmd.id === commandId)?.title ?? commandId
  );
}

interface NumberFieldProps {
  label: string;
  testId: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onCommit: (value: number) => void;
}

function NumberField({
  label,
  testId,
  value,
  min,
  max,
  step,
  onCommit,
}: NumberFieldProps) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    const parsed = Number(draft);
    if (!Number.isFinite(parsed)) {
      setDraft(String(value));
      return;
    }
    const clamped = Math.max(min, Math.min(max, parsed));
    setDraft(String(clamped));
    if (clamped !== value) {
      onCommit(clamped);
    }
  };

  return (
    <label className="flex items-center justify-between gap-3 text-[13px] text-[var(--text)]">
      <span>{label}</span>
      <input
        type="number"
        data-testid={testId}
        value={draft}
        min={min}
        max={max}
        step={step}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            commit();
          }
        }}
        className={INPUT_CLASS}
      />
    </label>
  );
}

function KeyboardSection() {
  const keymap = useSyncExternalStore(subscribeKeymap, getEffectiveKeymap);
  const [query, setQuery] = useState('');
  const [capturingId, setCapturingId] = useState<string | null>(null);
  const [conflict, setConflict] = useState<PendingConflict | null>(null);

  useEffect(() => {
    if (capturingId === null) {
      return undefined;
    }
    setKeyCaptureActive(true);
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        setCapturingId(null);
        return;
      }
      const chord = chordFromEvent(event);
      if (chord === null) {
        return;
      }
      setCapturingId(null);
      rebindCommand(capturingId, chord).catch((error: unknown) => {
        if (error instanceof KeymapConflictError) {
          setConflict({
            commandId: capturingId,
            chord,
            conflictId: error.conflictId,
          });
        }
      });
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      setKeyCaptureActive(false);
    };
  }, [capturingId]);

  const needle = query.trim().toLowerCase();
  const rows = COMMAND_REGISTRY.filter((cmd) => {
    const bound = keymap[cmd.id] ?? '';
    return (
      needle.length === 0 ||
      cmd.title.toLowerCase().includes(needle) ||
      cmd.id.toLowerCase().includes(needle) ||
      bound.toLowerCase().includes(needle) ||
      formatShortcutLabel(bound).toLowerCase().includes(needle)
    );
  });
  const defaults = getDefaultKeymap();

  return (
    <section
      aria-label="Keyboard shortcuts"
      className="flex flex-col gap-2"
      data-testid="settings-keyboard"
    >
      <div className="flex items-center gap-2">
        <h3 className="m-0 text-[12px] font-semibold text-[var(--text-muted)] flex-1">
          Keyboard shortcuts
        </h3>
        <button
          type="button"
          data-testid="settings-reset-all-keys"
          disabled={!hasAnyOverride()}
          onClick={() => void resetAllBindings()}
          className={`${BUTTON_CLASS} disabled:opacity-40 disabled:cursor-not-allowed`}
        >
          Reset all
        </button>
      </div>
      <input
        type="text"
        data-testid="settings-keymap-search"
        aria-label="Search shortcuts"
        placeholder="Search shortcuts…"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        className="w-full px-2.5 py-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-code)] text-[13px] text-[var(--text)] placeholder:text-[var(--text-faint)] focus:outline-none focus:border-[var(--accent)]"
      />
      {conflict !== null ? (
        <div
          role="alert"
          data-testid="settings-conflict"
          className="px-3 py-2 rounded-[4px] border border-[var(--accent)] bg-[var(--bg-page)] text-[12px] text-[var(--text)] flex flex-col gap-2"
        >
          <span>
            {formatShortcutLabel(conflict.chord)} is already used by{' '}
            {titleOf(conflict.conflictId)}. Rebinding will unbind it.
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              data-testid="settings-conflict-confirm"
              onClick={() => {
                void rebindCommand(conflict.commandId, conflict.chord, true);
                setConflict(null);
              }}
              className={BUTTON_CLASS}
            >
              Rebind and unbind other
            </button>
            <button
              type="button"
              data-testid="settings-conflict-cancel"
              onClick={() => setConflict(null)}
              className={BUTTON_CLASS}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      <ul
        className="m-0 p-0 list-none flex flex-col gap-1 max-h-[260px] overflow-y-auto"
        data-testid="settings-keymap-list"
      >
        {rows.map((cmd) => {
          const capturing = capturingId === cmd.id;
          const bound = keymap[cmd.id] ?? '';
          return (
            <li
              key={cmd.id}
              data-testid={`settings-key-row-${cmd.id}`}
              className="flex items-center justify-between gap-3 text-[13px] px-2 py-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-page)]"
            >
              <span className="truncate text-[var(--text)]">{cmd.title}</span>
              <span className="flex items-center gap-2 shrink-0">
                <kbd
                  data-testid={`settings-key-chord-${cmd.id}`}
                  style={{ fontFamily: 'var(--font-code)' }}
                  className="px-1.5 py-0.5 rounded-[4px] border border-[var(--line)] bg-[var(--bg-code)] text-[11px] text-[var(--accent)]"
                >
                  {capturing
                    ? 'Press keys… (Esc cancels)'
                    : bound
                      ? formatShortcutLabel(bound)
                      : 'unbound'}
                </kbd>
                <button
                  type="button"
                  data-testid={`settings-rebind-${cmd.id}`}
                  onClick={() => {
                    setConflict(null);
                    setCapturingId(cmd.id);
                  }}
                  className={BUTTON_CLASS}
                >
                  Rebind
                </button>
                <button
                  type="button"
                  data-testid={`settings-reset-${cmd.id}`}
                  disabled={!isCustomized(cmd.id)}
                  title={`Default: ${formatShortcutLabel(defaults[cmd.id] ?? '')}`}
                  onClick={() => void resetCommandBinding(cmd.id)}
                  className={`${BUTTON_CLASS} disabled:opacity-40 disabled:cursor-not-allowed`}
                >
                  Reset
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function WritingSection({ notebookId }: { notebookId: string | null }) {
  const pauseCommitMs = useSettingsStore((state) => state.pauseCommitMs);
  const strokeWidths = useSettingsStore((state) => state.strokeWidths);
  const setPauseCommitMs = useSettingsStore((state) => state.setPauseCommitMs);
  const setStrokeWidths = useSettingsStore((state) => state.setStrokeWidths);
  const notebook = useTreeStore((state) =>
    state.notebooks.find((nb) => nb.id === notebookId),
  );
  const setRuleSpacing = useTreeStore((state) => state.setNotebookRuleSpacing);
  const [calibrationCleared, setCalibrationCleared] = useState(false);

  const updateWidth = (index: number, value: number) => {
    const next: StrokeWidthsTuple = [...strokeWidths];
    next[index] = value;
    void setStrokeWidths(next);
  };

  const resetCalibration = async () => {
    await setSetting('calibration', '');
    useSettingsStore.setState({ calibration: { ...DEFAULT_CALIBRATION } });
    setCalibrationCleared(true);
  };

  return (
    <section
      aria-label="Writing"
      className="flex flex-col gap-2"
      data-testid="settings-writing"
    >
      <h3 className="m-0 text-[12px] font-semibold text-[var(--text-muted)]">
        Writing
      </h3>
      <NumberField
        label="Commit pause (ms)"
        testId="settings-pause-commit"
        value={pauseCommitMs}
        min={150}
        max={5000}
        step={50}
        onCommit={(value) => void setPauseCommitMs(value)}
      />
      {SIZE_LEVEL_LABELS.map((label, index) => (
        <NumberField
          key={label}
          label={`Stroke width: ${label}`}
          testId={`settings-stroke-width-${index}`}
          value={strokeWidths[index] ?? 1}
          min={0.5}
          max={8}
          step={0.1}
          onCommit={(value) => updateWidth(index, value)}
        />
      ))}
      {notebook ? (
        <NumberField
          label={`Rule spacing (px): ${notebook.name}`}
          testId="settings-rule-spacing"
          value={notebook.ruleSpacing}
          min={16}
          max={64}
          step={1}
          onCommit={(value) => void setRuleSpacing(notebook.id, value)}
        />
      ) : null}
      <div className="flex items-center justify-between gap-3 text-[13px] text-[var(--text)]">
        <span>
          {calibrationCleared
            ? 'Calibration cleared'
            : 'Handwriting calibration'}
        </span>
        <button
          type="button"
          data-testid="settings-reset-calibration"
          onClick={() => void resetCalibration()}
          className={BUTTON_CLASS}
        >
          Reset calibration
        </button>
      </div>
    </section>
  );
}

export function SettingsModal({
  open,
  onClose,
  notebookId,
}: SettingsModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const previous = document.activeElement;
    dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    return () => {
      if (previous instanceof HTMLElement) {
        previous.focus();
      }
    };
  }, [open]);

  if (!open) {
    return null;
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || dialogRef.current === null) {
      return;
    }
    const items = Array.from(
      dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE),
    );
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) {
      return;
    }
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      data-testid="settings-modal-backdrop"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[8vh]"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close settings"
        onClick={onClose}
        className="fixed inset-0 border-0 p-0 bg-[rgba(14,15,17,0.72)] cursor-default"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        data-testid="settings-modal"
        onKeyDown={handleKeyDown}
        style={{ width: '640px', maxWidth: 'calc(100vw - 32px)' }}
        className="relative z-10 max-h-[84vh] overflow-y-auto rounded-[8px] border border-[var(--line)] bg-[var(--bg-raised)] text-[var(--text)]"
      >
        <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between gap-2">
          <h2 className="m-0 text-[14px] font-semibold">Settings</h2>
          <button
            type="button"
            data-testid="settings-close-btn"
            onClick={onClose}
            className={BUTTON_CLASS}
          >
            Close
          </button>
        </div>
        <div className="p-4 flex flex-col gap-5">
          <KeyboardSection />
          <WritingSection notebookId={notebookId} />
        </div>
      </div>
    </div>
  );
}
