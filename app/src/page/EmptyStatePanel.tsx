import { useEffect, useReducer } from 'react';
import { getCommandById } from '../app/commands';
import { AtelierKeycap } from '../components/AtelierModal';
import { subscribeKeymap } from '../settings/keymapStore';
import { usePageStore } from '../stores/pageStore';
import { isDocEmpty, useEmptyStateStore } from './emptyStateStore';

interface ShortcutRow {
  key: string;
  label: string;
  commandId: string | null;
  fixedChord: string;
}

export const EMPTY_STATE_ROWS: readonly ShortcutRow[] = [
  {
    key: 'newPage',
    label: 'New page',
    commandId: 'nav.newPage',
    fixedChord: '',
  },
  {
    key: 'palette',
    label: 'Command palette',
    commandId: 'nav.palette',
    fixedChord: '',
  },
  {
    key: 'quickSwitcher',
    label: 'Quick switcher',
    commandId: 'nav.quickSwitcher',
    fixedChord: '',
  },
  {
    key: 'search',
    label: 'Search all notebooks',
    commandId: 'nav.searchAll',
    fixedChord: '',
  },
  {
    key: 'hand',
    label: 'Write or Hand mode',
    commandId: 'mode.toggleHand',
    fixedChord: '',
  },
  {
    key: 'draw',
    label: 'Free-draw',
    commandId: 'mode.toggleDraw',
    fixedChord: '',
  },
  { key: 'slash', label: 'Insert a block', commandId: null, fixedChord: '/' },
  {
    key: 'cheatSheet',
    label: 'All shortcuts',
    commandId: null,
    fixedChord: 'Hold Ctrl',
  },
];

function chordFor(row: ShortcutRow): string {
  if (row.commandId === null) {
    return row.fixedChord;
  }
  return getCommandById(row.commandId)?.shortcut ?? '';
}

export function EmptyStatePanel() {
  const dismissed = useEmptyStateStore((state) => state.dismissed);
  const dismiss = useEmptyStateStore((state) => state.dismiss);
  const docJson = usePageStore((state) => state.activePage?.docJson ?? null);
  const [, refresh] = useReducer((count: number) => count + 1, 0);

  useEffect(() => subscribeKeymap(refresh), []);

  const pageIsEmpty = docJson === null || isDocEmpty(docJson);
  if (dismissed || !pageIsEmpty) {
    return null;
  }

  return (
    <section
      data-testid="empty-state-panel"
      aria-label="Getting started"
      contentEditable={false}
      style={{
        boxShadow:
          'inset 0 1px 0 var(--surface-highlight), var(--shadow-sheet)',
      }}
      className="mt-6 max-w-[420px] p-4 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-raised)] text-[var(--text-muted)] select-none"
    >
      <ul className="m-0 p-0 list-none flex flex-col gap-2">
        {EMPTY_STATE_ROWS.map((row) => (
          <li
            key={row.key}
            data-testid={`empty-state-row-${row.key}`}
            className="flex items-center justify-between gap-6 text-[13px] text-[var(--text)]"
          >
            <span className="text-[var(--text-muted)]">{row.label}</span>
            <AtelierKeycap chord={chordFor(row)} />
          </li>
        ))}
      </ul>
      <button
        type="button"
        data-testid="empty-state-dismiss"
        onClick={() => void dismiss()}
        className="mt-3 pt-2.5 w-full text-left p-0 bg-transparent border-x-0 border-b-0 border-t border-[var(--line)] text-[12px] text-[var(--text-muted)] cursor-pointer hover:text-[var(--text)] transition-colors duration-[140ms]"
      >
        Don't show again
      </button>
    </section>
  );
}
