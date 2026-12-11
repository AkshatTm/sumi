import { Command } from 'cmdk';
import { useEffect, useRef, useState } from 'react';
import {
  COMMAND_CATEGORIES,
  COMMAND_REGISTRY,
  type CommandContext,
  type CommandDefinition,
  executeCommand,
} from '../app/commands';
import { AtelierKeycap, AtelierModal } from '../components/AtelierModal';
import { SearchIcon } from '../theme/icons';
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
  'mb-1.5 last:mb-0 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:tracking-[0.03em] [&_[cmdk-group-heading]]:text-[var(--text-faint)]';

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
        className="px-2.5 py-1.5 rounded-[6px] flex items-center justify-between gap-3 text-[13px] text-[var(--text)] cursor-pointer transition-colors duration-[120ms] aria-selected:bg-[var(--bg-selected)] aria-selected:text-[var(--text)] aria-disabled:opacity-40 aria-disabled:cursor-not-allowed"
      >
        <span className="truncate">{cmd.title}</span>
        {cmd.shortcut.length > 0 ? (
          <AtelierKeycap chord={cmd.shortcut} />
        ) : null}
      </Command.Item>
    );
  };

  return (
    <AtelierModal
      open={open}
      onClose={onClose}
      ariaLabel="Command palette"
      testId="command-palette"
      backdropTestId="command-palette-backdrop"
      width="560px"
      topOffset="pt-[18vh]"
      closeLabel="Close command palette"
    >
      <Command label="Command palette" loop shouldFilter={false}>
        <div className="px-3.5 py-2.5 border-b border-[var(--line)] focus-within:border-[var(--accent)] flex items-center gap-2.5 transition-colors duration-[140ms]">
          <SearchIcon size={15} className="shrink-0 text-[var(--text-faint)]" />
          <Command.Input
            value={search}
            onValueChange={handleSearchChange}
            data-testid="command-palette-input"
            autoFocus
            placeholder="Type a command…"
            className="w-full bg-transparent border-0 p-0 text-[14px] text-[var(--text)] placeholder:text-[var(--text-faint)] outline-none focus:outline-none focus-visible:outline-none"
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
                <Command.Group>{rankedCommands.map(renderItem)}</Command.Group>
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
    </AtelierModal>
  );
}
