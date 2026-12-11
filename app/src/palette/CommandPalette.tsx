import { Command } from 'cmdk';
import { useEffect, useRef, useState } from 'react';
import {
  COMMAND_CATEGORIES,
  COMMAND_REGISTRY,
  type CommandContext,
  type CommandDefinition,
  executeCommand,
} from '../app/commands';
import { formatShortcutLabel } from '../settings/keymapStore';
import { commandKeywords, rankCommands } from './paletteFilter';

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  commandContext: CommandContext;
}

function ensureCmdkJsdomShims(): void {
  if (
    typeof window !== 'undefined' &&
    typeof window.ResizeObserver === 'undefined'
  ) {
    class NoopResizeObserver {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
    (
      window as unknown as { ResizeObserver: typeof ResizeObserver }
    ).ResizeObserver = NoopResizeObserver as unknown as typeof ResizeObserver;
    (
      globalThis as unknown as { ResizeObserver: typeof ResizeObserver }
    ).ResizeObserver = NoopResizeObserver as unknown as typeof ResizeObserver;
  }
  if (
    typeof Element !== 'undefined' &&
    typeof Element.prototype.scrollIntoView !== 'function'
  ) {
    Element.prototype.scrollIntoView = () => {};
  }
}

const GROUP_CLASS =
  'mb-1 last:mb-0 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[12px] [&_[cmdk-group-heading]]:text-[var(--text-faint)]';

export function CommandPalette({
  open,
  onClose,
  commandContext,
}: CommandPaletteProps) {
  const [search, setSearch] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  const handleSearchChange = (value: string) => {
    setSearch(value);
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
  };

  if (open) {
    ensureCmdkJsdomShims();
  }

  useEffect(() => {
    if (open) {
      setSearch('');
    }
  }, [open]);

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

  const rankedCommands =
    search.trim().length > 0 ? rankCommands(COMMAND_REGISTRY, search) : null;

  const renderItem = (cmd: CommandDefinition) => {
    const paletteEvalContext: CommandContext = {
      ...commandContext,
      overlayOpen: false,
    };
    const enabled = cmd.when ? cmd.when(paletteEvalContext) : true;
    return (
      <Command.Item
        key={cmd.id}
        data-testid={`palette-item-${cmd.id}`}
        value={cmd.title}
        keywords={commandKeywords(cmd)}
        disabled={!enabled}
        onSelect={() => {
          onClose();
          executeCommand(cmd.id, paletteEvalContext);
        }}
        className="px-2.5 py-1.5 rounded-[4px] flex items-center justify-between gap-3 text-[13px] text-[var(--text)] cursor-pointer aria-selected:bg-[var(--bg-selected)] aria-selected:text-[var(--text)] aria-disabled:opacity-40 aria-disabled:cursor-not-allowed"
      >
        <span className="truncate">{cmd.title}</span>
        <kbd
          style={{ fontFamily: 'var(--font-code)' }}
          className="shrink-0 px-1.5 py-0.5 rounded-[4px] border border-[var(--line)] bg-[var(--bg-code)] text-[12px] text-[var(--text-muted)]"
        >
          {formatShortcutLabel(cmd.shortcut)}
        </kbd>
      </Command.Item>
    );
  };

  return (
    <div
      data-testid="command-palette-backdrop"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[20vh]"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close command palette"
        onClick={onClose}
        className="fixed inset-0 border-0 p-0 bg-[rgba(14,15,17,0.72)] cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        data-testid="command-palette"
        style={{ width: '560px', maxWidth: 'calc(100vw - 32px)' }}
        className="relative z-10 rounded-[8px] border border-[var(--line)] bg-[var(--bg-raised)] text-[var(--text)] overflow-hidden"
      >
        <Command label="Command palette" loop shouldFilter={false}>
          <div className="border-b border-[var(--line)] px-3 py-2">
            <Command.Input
              value={search}
              onValueChange={handleSearchChange}
              data-testid="command-palette-input"
              autoFocus
              placeholder="Type a command…"
              className="w-full bg-transparent border-0 p-0 text-[14px] text-[var(--text)] placeholder:text-[var(--text-faint)] focus:outline-none"
            />
          </div>

          <Command.List
            ref={listRef}
            data-testid="command-palette-list"
            className="max-h-[360px] overflow-y-auto p-1.5"
          >
            <Command.Empty className="px-3 py-6 text-center text-[13px] text-[var(--text-muted)]">
              No matching commands.
            </Command.Empty>

            {rankedCommands
              ? rankedCommands.length > 0 && (
                  <Command.Group>
                    {rankedCommands.map(renderItem)}
                  </Command.Group>
                )
              : COMMAND_CATEGORIES.map((category) => {
                  const items = COMMAND_REGISTRY.filter(
                    (cmd) => cmd.category === category,
                  );
                  if (items.length === 0) {
                    return null;
                  }
                  return (
                    <Command.Group
                      key={category}
                      heading={category}
                      className={GROUP_CLASS}
                    >
                      {items.map(renderItem)}
                    </Command.Group>
                  );
                })}
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
