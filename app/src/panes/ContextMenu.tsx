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
  danger?: boolean;
  onSelect: () => void;
}

export function MenuItem({ label, danger = false, onSelect }: MenuItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onSelect}
      style={{ color: danger ? 'var(--mode-erase)' : 'var(--text)' }}
      className="w-full h-[32px] px-3 flex items-center text-left text-[13px] bg-transparent border-0 rounded-[4px] hover:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-hover)] focus-visible:outline-none"
    >
      {label}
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
      style={{ left: `${x}px`, top: `${y}px` }}
      className="fixed z-50 min-w-[180px] max-h-[60vh] overflow-y-auto p-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-raised)] shadow-[0_4px_12px_rgba(0,0,0,0.3)]"
    >
      {children}
    </div>,
    document.body,
  );
}
