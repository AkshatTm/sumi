import { setInkColor } from '../editor/extensions/BlockActions';
import { formatShortcutLabel } from '../settings/keymapStore';
import { useEditorUiStore } from '../stores/editorUiStore';
import { useModeStore } from '../stores/modeStore';
import { type InkColor, useSizeStore } from '../stores/sizeStore';

interface PenDefinition {
  testId: string;
  color: InkColor;
  title: string;
  swatch: string;
  swatchOpacity: number;
}

const PENS: readonly PenDefinition[] = [
  {
    testId: 'pen-bar-pen',
    color: 0,
    title: `Pen (${formatShortcutLabel('Alt+1')})`,
    swatch: 'var(--ink-pen, var(--ink-white))',
    swatchOpacity: 1,
  },
  {
    testId: 'pen-bar-red',
    color: 2,
    title: `Red pen (${formatShortcutLabel('Alt+2')})`,
    swatch: 'var(--ink-red)',
    swatchOpacity: 1,
  },
  {
    testId: 'pen-bar-highlighter',
    color: 3,
    title: `Highlighter (${formatShortcutLabel('Alt+3')})`,
    swatch: '#F5D76E',
    swatchOpacity: 0.6,
  },
];

const BUTTON_CLASS =
  'w-[28px] h-[28px] shrink-0 p-0 flex items-center justify-center rounded-[6px] border bg-transparent text-[var(--text-muted)] hover:text-[var(--text)] transition-[color,background-color,border-color,opacity] duration-[160ms] cursor-pointer';

function ringColor(active: boolean): string {
  return active ? 'var(--accent)' : 'transparent';
}

function selectPen(color: InkColor): void {
  const modeState = useModeStore.getState();
  modeState.setHandMode(false);
  modeState.setMode('write');
  setInkColor(useEditorUiStore.getState().activeEditor, color);
}

export function PenBar() {
  const color = useSizeStore((state) => state.color);
  const mode = useModeStore((state) => state.mode);
  const handMode = useModeStore((state) => state.handMode);
  const eraserActive = mode === 'erase';
  const handActive = handMode && mode === 'write';

  return (
    <div
      role="toolbar"
      aria-label="Pens"
      data-testid="pen-bar"
      className="h-[32px] px-1 flex items-center gap-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-raised)]"
    >
      {PENS.map((pen) => {
        const active = !eraserActive && !handActive && color === pen.color;
        return (
          <button
            key={pen.testId}
            type="button"
            data-testid={pen.testId}
            title={pen.title}
            aria-label={pen.title}
            aria-pressed={active}
            onClick={() => selectPen(pen.color)}
            className={BUTTON_CLASS}
            style={{ borderColor: ringColor(active) }}
          >
            <span
              aria-hidden="true"
              className="w-3 h-3 rounded-full block transition-opacity duration-[160ms]"
              style={{
                backgroundColor: pen.swatch,
                opacity: pen.swatchOpacity,
              }}
            />
          </button>
        );
      })}
      <button
        type="button"
        data-testid="pen-bar-eraser"
        title={`Eraser (${formatShortcutLabel('Ctrl+E')})`}
        aria-label={`Eraser (${formatShortcutLabel('Ctrl+E')})`}
        aria-pressed={eraserActive}
        onClick={() => useModeStore.getState().toggleEraseMode()}
        className={BUTTON_CLASS}
        style={{ borderColor: ringColor(eraserActive) }}
      >
        <span
          aria-hidden="true"
          className="w-3 h-2 rounded-[2px] block transition-opacity duration-[160ms]"
          style={{ backgroundColor: 'var(--mode-erase)' }}
        />
      </button>
      <span
        aria-hidden="true"
        className="w-px h-[18px] mx-0.5 bg-[var(--line)]"
      />
      <button
        type="button"
        data-testid="pen-bar-hand"
        title={`Toggle Hand Mode (${formatShortcutLabel('Ctrl+Shift+H')})`}
        aria-label={`Toggle Hand Mode (${formatShortcutLabel('Ctrl+Shift+H')})`}
        aria-pressed={handActive}
        onClick={() => useModeStore.getState().toggleHandMode()}
        className={`${BUTTON_CLASS} text-[12px] tabular-nums`}
        style={{
          borderColor: ringColor(handActive),
          color: handActive
            ? 'var(--mode-hand, var(--accent))'
            : 'var(--mode-write, var(--ink-white))',
        }}
      >
        {handActive ? 'H' : 'W'}
      </button>
    </div>
  );
}
