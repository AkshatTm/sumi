import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
} from 'react';
import { createPortal } from 'react-dom';

interface ContextMenuProps {
  x: number;
  y: number;
  onClose: () => void;
  children: ReactNode;
}

interface MenuItemProps {
  label: string;
  shortcut?: string | undefined;
  danger?: boolean | undefined;
  onSelect: () => void;
}

export function MenuItem({
  label,
  shortcut,
  danger = false,
  onSelect,
}: MenuItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onSelect}
      className={`w-full h-[30px] px-2.5 flex items-center justify-between gap-4 text-left text-[13px] bg-transparent border-0 rounded-[6px] tabular-nums transition-[background-color,color] duration-[140ms] ease-[var(--ease-atelier)] hover:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-hover)] focus-visible:outline-none cursor-pointer ${
        danger ? 'text-[var(--mode-erase)]' : 'text-[var(--text)]'
      }`}
    >
      <span className="truncate">{label}</span>
      {shortcut && (
        <span
          style={{ fontFamily: 'var(--font-code)' }}
          className="shrink-0 text-[11px] text-[var(--text-faint)] tabular-nums"
        >
          {shortcut}
        </span>
      )}
    </button>
  );
}

function menuItemsOf(menu: HTMLElement): HTMLElement[] {
  return Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));
}

function nextFocusIndex(key: string, current: number, count: number) {
  if (key === 'ArrowDown') {
    return (current + 1) % count;
  }
  if (key === 'ArrowUp') {
    return (current - 1 + count) % count;
  }
  if (key === 'Home') {
    return 0;
  }
  if (key === 'End') {
    return count - 1;
  }
  return null;
}

export function ContextMenu({ x, y, onClose, children }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const menu = menuRef.current;
    if (menu) {
      menuItemsOf(menu)[0]?.focus();
    }
  }, []);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('[role="menu"]')) {
        return;
      }
      onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = menuItemsOf(event.currentTarget);
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = nextFocusIndex(event.key, current, items.length);
    if (next === null || items.length === 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    items[next]?.focus();
  };

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      tabIndex={-1}
      data-testid="context-menu"
      onKeyDown={handleMenuKeyDown}
      style={{ left: `${x}px`, top: `${y}px`, transformOrigin: 'top left' }}
      className="atelier-popover-surface fixed z-50 min-w-[184px] max-h-[60vh] overflow-y-auto p-1 rounded-[8px]"
    >
      {children}
    </div>,
    document.body,
  );
}
