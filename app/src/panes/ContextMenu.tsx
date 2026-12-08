import { type ReactNode, useEffect } from 'react';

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
      className="w-full h-[32px] px-3 flex items-center text-left text-[13px] bg-transparent border-0 rounded-[4px] hover:bg-[var(--bg-hover)]"
    >
      {label}
    </button>
  );
}

export function ContextMenu({ x, y, onClose, children }: ContextMenuProps) {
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

  return (
    <div
      role="menu"
      data-testid="context-menu"
      style={{ left: `${x}px`, top: `${y}px` }}
      className="fixed z-50 min-w-[180px] p-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-raised)] shadow-[0_4px_12px_rgba(0,0,0,0.3)]"
    >
      {children}
    </div>
  );
}
