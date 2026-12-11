import {
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useState,
} from 'react';

interface ResizablePaneProps {
  testId: string;
  handleTestId: string;
  label: string;
  open: boolean;
  defaultWidth: number;
  minWidth: number;
  maxWidth: number;
  background: string;
  children: ReactNode;
}

export function clampWidth(width: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, width));
}

export function ResizablePane({
  testId,
  handleTestId,
  label,
  open,
  defaultWidth,
  minWidth,
  maxWidth,
  background,
  children,
}: ResizablePaneProps) {
  const [width, setWidth] = useState(defaultWidth);
  const [resizing, setResizing] = useState(false);

  const handlePointerDown = (event: ReactPointerEvent<HTMLHRElement>) => {
    if (event.pointerType === 'pen') {
      return;
    }
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = width;
    setResizing(true);

    const handleMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerType === 'pen') {
        return;
      }
      setWidth(
        clampWidth(
          startWidth + (moveEvent.clientX - startX),
          minWidth,
          maxWidth,
        ),
      );
    };

    const handleUp = () => {
      setResizing(false);
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  return (
    <aside
      data-testid={testId}
      data-collapsed={open ? 'false' : 'true'}
      aria-label={label}
      aria-hidden={!open}
      inert={!open}
      style={{
        width: open ? `${width}px` : '0px',
        backgroundColor: background,
      }}
      className={`relative shrink-0 h-full overflow-hidden border-r border-[var(--line)] ${
        resizing
          ? ''
          : 'transition-[width] duration-[160ms] ease-[var(--ease-atelier)]'
      }`}
    >
      <div
        style={{ width: `${width}px` }}
        className="h-full flex flex-col min-h-0"
      >
        {children}
      </div>
      <hr
        aria-orientation="vertical"
        aria-label={`Resize ${label}`}
        data-testid={handleTestId}
        onPointerDown={handlePointerDown}
        className={`m-0 border-0 absolute top-0 right-0 bottom-0 w-[4px] cursor-col-resize z-10 transition-colors duration-[140ms] ease-[var(--ease-atelier)] ${
          resizing
            ? 'bg-[var(--accent)]/80'
            : 'bg-transparent hover:bg-[var(--accent)]/60'
        }`}
      />
    </aside>
  );
}
