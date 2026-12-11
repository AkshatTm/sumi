import { open as openDialog } from '@tauri-apps/plugin-dialog';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
} from 'react';
import { getCommandById } from '../app/commands';
import {
  applyNotebookFonts,
  availablePageFonts,
  DEFAULT_PAGE_FONT,
} from '../fonts';
import {
  getDbStatus,
  getNotebookFonts,
  getSettings,
  isTauriRuntime,
  setNotebookFonts,
  setSetting,
} from '../ipc/client';
import { formatShortcutLabel, subscribeKeymap } from '../settings/keymapStore';
import { usePageStore } from '../stores/pageStore';
import { useScreensStore } from '../stores/screensStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useTreeStore } from '../stores/treeStore';

export const ONBOARDING_SETTING_KEY = 'onboardingComplete';

const STEP_COUNT = 6;

const FOCUSABLE =
  'button:not([disabled]), select:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

function chordOf(commandId: string): string {
  return getCommandById(commandId)?.shortcut ?? '';
}

function Chord({ commandId, fixed }: { commandId?: string; fixed?: string }) {
  const text = formatShortcutLabel(fixed ?? chordOf(commandId ?? ''));
  return (
    <kbd
      style={{ fontFamily: 'var(--font-code)' }}
      className="text-[12px] text-[var(--text)]"
    >
      {text}
    </kbd>
  );
}

function ChordRow({
  label,
  commandId,
  fixed,
  testId,
}: {
  label: string;
  commandId?: string;
  fixed?: string;
  testId: string;
}) {
  return (
    <li
      data-testid={testId}
      className="flex items-center justify-between gap-6 text-[13px]"
    >
      <span>{label}</span>
      {fixed !== undefined ? (
        <Chord fixed={fixed} />
      ) : (
        <Chord commandId={commandId ?? ''} />
      )}
    </li>
  );
}

function ChordList({ children }: { children: ReactNode }) {
  return (
    <ul className="m-0 mt-3 p-0 list-none flex flex-col gap-1.5 text-[var(--text-muted)]">
      {children}
    </ul>
  );
}

function useActiveNotebookId(): string | null {
  const sectionId = usePageStore(
    (state) => state.activePage?.sectionId ?? null,
  );
  return useTreeStore((state) => {
    const owner =
      sectionId === null
        ? undefined
        : state.notebooks.find((notebook) =>
            notebook.sections.some((section) => section.id === sectionId),
          );
    return owner?.id ?? state.notebooks[0]?.id ?? null;
  });
}

function WelcomeStep() {
  return (
    <p className="m-0 text-[13px] leading-relaxed text-[var(--text-muted)]">
      Sumi is a handwriting-first notebook for your pen tablet. Everything stays
      on this PC.
    </p>
  );
}

function LocationStep() {
  const [path, setPath] = useState<string>('');
  const dbPath = usePageStore((state) => state.dbStatus?.dbPath ?? null);
  const chooseDbFolder = usePageStore((state) => state.chooseDbFolder);

  useEffect(() => {
    let active = true;
    void getDbStatus().then((status) => {
      if (active) {
        setPath(status.dbPath);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const shown = dbPath ?? path;

  const change = async () => {
    const selected = await openDialog({
      directory: true,
      multiple: false,
      title: 'Choose Sumi Database Folder',
    });
    if (typeof selected === 'string' && selected.length > 0) {
      await chooseDbFolder(selected);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-[13px] text-[var(--text-muted)]">
        Your notes are stored in this database file.
      </p>
      <code
        data-testid="welcome-db-path"
        style={{ fontFamily: 'var(--font-code)' }}
        className="block break-all rounded-[4px] border border-[var(--line)] bg-[var(--bg-page)] px-2 py-1.5 text-[12px] text-[var(--text)]"
      >
        {shown}
      </code>
      {isTauriRuntime() && (
        <div>
          <button
            type="button"
            data-testid="welcome-change-folder"
            onClick={() => void change()}
            className="px-3 py-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] text-[var(--text)] cursor-pointer hover:bg-[var(--bg-hover)]"
          >
            Change folder…
          </button>
        </div>
      )}
    </div>
  );
}

function PenStep() {
  return (
    <div>
      <p className="m-0 text-[13px] leading-relaxed text-[var(--text-muted)]">
        In Write mode the pen only writes, erases and lassos. Switch to Hand
        mode to point and select with the pen.
      </p>
      <ChordList>
        <ChordRow
          testId="welcome-chord-hand"
          label="Write or Hand mode"
          commandId="mode.toggleHand"
        />
        <ChordRow
          testId="welcome-chord-pen1"
          label="Pen"
          commandId="ink.colorWhite"
        />
        <ChordRow
          testId="welcome-chord-pen2"
          label="Red pen"
          commandId="ink.colorRed"
        />
        <ChordRow
          testId="welcome-chord-pen3"
          label="Highlighter"
          commandId="ink.colorHighlight"
        />
        <ChordRow
          testId="welcome-chord-erase"
          label="Eraser"
          commandId="mode.toggleErase"
        />
        <ChordRow
          testId="welcome-chord-draw"
          label="Free-draw"
          commandId="mode.toggleDraw"
        />
      </ChordList>
    </div>
  );
}

function CalibrateStep({ onCalibrate }: { onCalibrate: () => void }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-[13px] leading-relaxed text-[var(--text-muted)]">
        Write a few sample lines so Sumi can learn your handwriting. It takes
        about a minute and you can redo it any time in Settings.
      </p>
      <div>
        <button
          type="button"
          data-testid="welcome-calibrate"
          onClick={onCalibrate}
          className="px-3 py-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] text-[var(--text)] cursor-pointer hover:bg-[var(--bg-hover)]"
        >
          Calibrate now
        </button>
      </div>
      <p className="m-0 text-[12px] text-[var(--text-faint)]">
        Or press Next to do it later.
      </p>
    </div>
  );
}

function FontStep() {
  const notebookId = useActiveNotebookId();
  const [selected, setSelected] = useState<string>(DEFAULT_PAGE_FONT);
  const [busy, setBusy] = useState(false);
  const fonts = availablePageFonts();

  useEffect(() => {
    if (notebookId === null) {
      return;
    }
    let active = true;
    void getNotebookFonts(notebookId)
      .then((current) => {
        if (active) {
          setSelected(current.fontFamily);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [notebookId]);

  const pick = async (fontFamily: string) => {
    setSelected(fontFamily);
    if (notebookId === null) {
      return;
    }
    setBusy(true);
    try {
      const current = await getNotebookFonts(notebookId);
      const saved = await setNotebookFonts(
        notebookId,
        fontFamily,
        current.codeFont,
      );
      applyNotebookFonts(saved);
    } catch {
      setSelected(DEFAULT_PAGE_FONT);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-[13px] text-[var(--text-muted)]">
        Pick the page font for this notebook, or keep Inter.
      </p>
      <fieldset
        aria-label="Page font"
        className="m-0 p-0 border-0 flex flex-wrap gap-2"
      >
        {fonts.map((font) => {
          const active = font.id === selected;
          return (
            <button
              key={font.id}
              type="button"
              aria-pressed={active}
              disabled={busy}
              data-testid={`welcome-font-${font.id}`}
              onClick={() => void pick(font.id)}
              style={{
                fontFamily: font.stack,
                borderColor: active ? 'var(--accent)' : 'var(--line)',
              }}
              className="px-3 py-1 rounded-[4px] border bg-[var(--bg-raised)] text-[13px] text-[var(--text)] cursor-pointer hover:bg-[var(--bg-hover)]"
            >
              {font.id === DEFAULT_PAGE_FONT
                ? `Keep ${font.label}`
                : font.label}
            </button>
          );
        })}
      </fieldset>
    </div>
  );
}

function ReadyStep() {
  return (
    <div>
      <p className="m-0 text-[13px] text-[var(--text-muted)]">
        You can reopen this tour from the command palette.
      </p>
      <ChordList>
        <ChordRow
          testId="welcome-key-palette"
          label="Command palette"
          commandId="nav.palette"
        />
        <ChordRow
          testId="welcome-key-search"
          label="Search all notebooks"
          commandId="nav.searchAll"
        />
        <ChordRow
          testId="welcome-key-newPage"
          label="New page"
          commandId="nav.newPage"
        />
        <ChordRow testId="welcome-key-slash" label="Insert a block" fixed="/" />
        <ChordRow
          testId="welcome-key-cheat"
          label="All shortcuts"
          fixed="Hold Ctrl"
        />
        <ChordRow
          testId="welcome-key-hand"
          label="Write or Hand mode"
          commandId="mode.toggleHand"
        />
      </ChordList>
    </div>
  );
}

const STEP_TITLES: readonly string[] = [
  'Welcome to Sumi',
  'Where your notes live',
  'Pen and modes',
  'Calibrate your handwriting',
  'Notebook font',
  "You're set",
];

const BUTTON =
  'px-3 py-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] text-[var(--text)] cursor-pointer hover:bg-[var(--bg-hover)] disabled:opacity-40 disabled:cursor-default';

export function WelcomeTour() {
  const openScreen = useScreensStore((state) => state.openScreen);
  const closeScreen = useScreensStore((state) => state.close);
  const open = openScreen === 'welcome';
  const [step, setStep] = useState(0);
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => subscribeKeymap(refresh), []);

  useEffect(() => {
    if (open) {
      setStep(0);
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const first = dialogRef.current?.querySelector<HTMLElement>(
      '[data-testid="welcome-next"]',
    );
    first?.focus();
  }, [open]);

  const finish = useCallback(
    async (afterClose?: () => void) => {
      closeScreen();
      afterClose?.();
      await setSetting(ONBOARDING_SETTING_KEY, '1');
    },
    [closeScreen],
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        void finish();
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }
      const nodes = dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE);
      if (!nodes || nodes.length === 0) {
        return;
      }
      const firstNode = nodes[0];
      const lastNode = nodes[nodes.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === firstNode || active === null)) {
        event.preventDefault();
        lastNode?.focus();
      } else if (!event.shiftKey && active === lastNode) {
        event.preventDefault();
        firstNode?.focus();
      } else if (!dialogRef.current?.contains(active)) {
        event.preventDefault();
        firstNode?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, finish]);

  if (!open) {
    return null;
  }

  const last = step === STEP_COUNT - 1;
  const title = STEP_TITLES[step] ?? '';

  const body = (() => {
    switch (step) {
      case 0:
        return <WelcomeStep />;
      case 1:
        return <LocationStep />;
      case 2:
        return <PenStep />;
      case 3:
        return (
          <CalibrateStep
            onCalibrate={() =>
              void finish(() =>
                useSettingsStore.getState().setCalibrationModalOpen(true),
              )
            }
          />
        );
      case 4:
        return <FontStep />;
      default:
        return <ReadyStep />;
    }
  })();

  return (
    <div
      data-testid="welcome-backdrop"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh]"
    >
      <div
        aria-hidden="true"
        className="fixed inset-0 bg-[rgba(14,15,17,0.72)]"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-title"
        data-testid="welcome-dialog"
        style={{ width: '560px', maxWidth: 'calc(100vw - 32px)' }}
        className="relative z-10 rounded-[8px] border border-[var(--line)] bg-[var(--bg-raised)] p-4 text-[var(--text)]"
      >
        <div className="flex items-center gap-3 mb-3">
          <img src="/sumi-logo.svg" alt="" width={32} height={32} />
          <h2
            id="welcome-title"
            data-testid="welcome-title"
            className="m-0 text-[14px] font-semibold"
          >
            {title}
          </h2>
        </div>
        <div data-testid={`welcome-step-${step + 1}`} className="min-h-[190px]">
          {body}
        </div>
        <div className="mt-4 flex items-center justify-between">
          <div
            role="img"
            aria-label={`Step ${step + 1} of ${STEP_COUNT}`}
            data-testid="welcome-dots"
            className="flex items-center gap-1.5"
          >
            {STEP_TITLES.map((stepTitle, index) => (
              <span
                key={stepTitle}
                data-active={index === step}
                className="inline-block h-[6px] w-[6px] rounded-full"
                style={{
                  backgroundColor:
                    index === step ? 'var(--accent)' : 'var(--line)',
                }}
              />
            ))}
          </div>
          <div className="flex items-center gap-2">
            {!last && (
              <button
                type="button"
                data-testid="welcome-skip"
                onClick={() => void finish()}
                className={BUTTON}
              >
                Skip
              </button>
            )}
            <button
              type="button"
              data-testid="welcome-back"
              disabled={step === 0}
              onClick={() => setStep((value) => Math.max(0, value - 1))}
              className={BUTTON}
            >
              Back
            </button>
            <button
              type="button"
              data-testid="welcome-next"
              onClick={() =>
                last
                  ? void finish()
                  : setStep((value) => Math.min(STEP_COUNT - 1, value + 1))
              }
              className={BUTTON}
            >
              {last ? 'Start writing' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function useFirstRunWelcome(): void {
  useEffect(() => {
    let active = true;
    void getSettings()
      .then((settings) => {
        if (active && settings[ONBOARDING_SETTING_KEY] !== '1') {
          useScreensStore.getState().show('welcome');
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
}
