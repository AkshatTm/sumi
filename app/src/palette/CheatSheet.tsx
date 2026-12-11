import { COMMAND_CATEGORIES, COMMAND_REGISTRY } from '../app/commands';
import { formatShortcutLabel } from '../settings/keymapStore';

export interface CheatSheetProps {
  open: boolean;
}

export function CheatSheet({ open }: CheatSheetProps) {
  if (!open) {
    return null;
  }

  return (
    <div
      data-testid="cheat-sheet-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcut cheat sheet"
      style={{ backgroundColor: 'rgba(17, 13, 24, 0.92)' }}
      className="fixed inset-0 z-[60] overflow-y-auto p-8 flex items-start justify-center"
    >
      <div className="w-full max-w-[960px] flex flex-col gap-6">
        <header className="pb-3 border-b border-[var(--line)] flex items-baseline justify-between gap-4">
          <h2 className="m-0 text-[18px] font-semibold text-[var(--text)]">
            Sumi Shortcuts
          </h2>
          <span className="text-[12px] text-[var(--text-muted)]">
            Release Ctrl to close
          </span>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {COMMAND_CATEGORIES.map((category) => {
            const items = COMMAND_REGISTRY.filter(
              (cmd) => cmd.category === category,
            );
            if (items.length === 0) {
              return null;
            }
            return (
              <section
                key={category}
                data-testid={`cheat-sheet-group-${category}`}
                className="rounded-[8px] border border-[var(--line)] bg-[var(--bg-page)] p-3 flex flex-col gap-2"
              >
                <h3 className="m-0 pb-1 border-b border-[var(--line)] text-[12px] font-semibold text-[var(--text-muted)]">
                  {category}
                </h3>
                <ul className="m-0 p-0 list-none flex flex-col gap-1.5">
                  {items.map((cmd) => (
                    <li
                      key={cmd.id}
                      data-testid={`cheat-sheet-item-${cmd.id}`}
                      className="flex items-center justify-between gap-3 text-[12px]"
                    >
                      <span className="text-[var(--text)] truncate">
                        {cmd.title}
                      </span>
                      <kbd
                        style={{ fontFamily: 'var(--font-code)' }}
                        className="shrink-0 px-1.5 py-0.5 rounded-[4px] border border-[var(--line)] bg-[var(--bg-code)] text-[11px] text-[var(--accent)]"
                      >
                        {formatShortcutLabel(cmd.shortcut)}
                      </kbd>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
