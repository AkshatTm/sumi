import { COMMAND_CATEGORIES, COMMAND_REGISTRY } from '../app/commands';
import { AtelierKeycap } from '../components/AtelierModal';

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
      style={{ backgroundColor: 'rgba(15, 16, 19, 0.94)' }}
      className="fixed inset-0 z-[60] overflow-y-auto p-8 flex items-start justify-center"
    >
      <div
        style={{
          animation:
            'atelier-dialog-in var(--dur-med) var(--ease-atelier) both',
        }}
        className="w-full max-w-[960px] flex flex-col gap-6"
      >
        <header className="pb-3.5 border-b border-[var(--line)] flex items-center justify-between gap-4">
          <h2 className="m-0 text-[18px] font-semibold tracking-[-0.02em] text-[var(--text)]">
            Sumi shortcuts
          </h2>
          <span className="inline-flex items-center gap-2 text-[12px] text-[var(--text-muted)]">
            <span>Release</span>
            <AtelierKeycap chord="Ctrl" />
            <span>to close</span>
          </span>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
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
                className="bg-[var(--bg-page)] border border-[var(--line)] rounded-[10px] p-3.5 flex flex-col gap-2.5"
              >
                <h3 className="m-0 pb-1.5 border-b border-[var(--line)] text-[12px] font-semibold text-[var(--text-muted)]">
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
                      {cmd.shortcut.length > 0 ? (
                        <AtelierKeycap chord={cmd.shortcut} accent />
                      ) : null}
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
