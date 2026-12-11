import type { ComponentType } from 'react';
import { setInkColor } from '../editor/extensions/BlockActions';
import { formatShortcutLabel } from '../settings/keymapStore';
import { useEditorUiStore } from '../stores/editorUiStore';
import { useModeStore } from '../stores/modeStore';
import { type InkColor, useSizeStore } from '../stores/sizeStore';
import {
  EraserIcon,
  HandIcon,
  HighlighterIcon,
  PenNibIcon,
  type SumiIconProps,
} from '../theme/icons';

interface PenDefinition {
  testId: string;
  color: InkColor;
  title: string;
  swatch: string;
  Icon: ComponentType<SumiIconProps>;
}

const PENS: readonly PenDefinition[] = [
  {
    testId: 'pen-bar-pen',
    color: 0,
    title: `Pen (${formatShortcutLabel('Alt+1')})`,
    swatch: 'var(--ink-pen, var(--ink-white))',
    Icon: PenNibIcon,
  },
  {
    testId: 'pen-bar-red',
    color: 2,
    title: `Red pen (${formatShortcutLabel('Alt+2')})`,
    swatch: 'var(--ink-red)',
    Icon: PenNibIcon,
  },
  {
    testId: 'pen-bar-highlighter',
    color: 3,
    title: `Highlighter (${formatShortcutLabel('Alt+3')})`,
    swatch: '#F5D76E',
    Icon: HighlighterIcon,
  },
];

const TOOL_BUTTON_CLASS =
  'w-[28px] h-[28px] shrink-0 p-0 flex items-center justify-center rounded-[6px] border hover:bg-[var(--bg-hover)] transition-[color,background-color,border-color,transform] duration-[160ms] active:scale-[0.97] cursor-pointer';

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
      style={{
        boxShadow:
          'inset 0 1px 0 var(--surface-highlight), var(--shadow-sheet)',
      }}
      className="h-[36px] px-1.5 flex items-center gap-1 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-raised)]"
    >
      {PENS.map((pen) => {
        const active = !eraserActive && !handActive && color === pen.color;
        const { Icon } = pen;
        return (
          <button
            key={pen.testId}
            type="button"
            data-testid={pen.testId}
            title={pen.title}
            aria-label={pen.title}
            aria-pressed={active}
            onClick={() => selectPen(pen.color)}
            className={`${TOOL_BUTTON_CLASS} ${
              active ? 'bg-[var(--accent-subtle)]' : 'bg-transparent'
            }`}
            style={{
              borderColor: active ? 'var(--accent)' : 'transparent',
              color: pen.swatch,
            }}
          >
            <Icon size={14} />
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
        className={`${TOOL_BUTTON_CLASS} ${
          eraserActive ? 'bg-[var(--accent-subtle)]' : 'bg-transparent'
        }`}
        style={{
          borderColor: eraserActive ? 'var(--accent)' : 'transparent',
          color: 'var(--mode-erase)',
        }}
      >
        <EraserIcon size={14} />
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
        className={`h-[28px] shrink-0 px-1 flex items-center gap-0.5 rounded-[6px] border transition-[color,background-color,border-color,transform] duration-[160ms] active:scale-[0.97] cursor-pointer ${
          handActive ? 'bg-[var(--accent-subtle)]' : 'bg-[var(--bg-code)]'
        }`}
        style={{
          borderColor: handActive ? 'var(--accent)' : 'var(--line)',
        }}
      >
        <span
          aria-hidden="true"
          className={`h-[20px] px-1.5 rounded-[4px] inline-flex items-center gap-1 text-[11px] font-medium transition-[color,background-color] duration-[160ms] ${
            !handActive
              ? 'bg-[var(--bg-selected)] text-[var(--mode-write)]'
              : 'text-[var(--text-faint)]'
          }`}
        >
          <PenNibIcon size={11} />
          <span>Write</span>
        </span>
        <span
          aria-hidden="true"
          className={`h-[20px] px-1.5 rounded-[4px] inline-flex items-center gap-1 text-[11px] font-medium transition-[color,background-color] duration-[160ms] ${
            handActive
              ? 'bg-[var(--bg-selected)] text-[var(--mode-hand)]'
              : 'text-[var(--text-faint)]'
          }`}
        >
          <HandIcon size={11} />
          <span>Hand</span>
        </span>
      </button>
    </div>
  );
}
