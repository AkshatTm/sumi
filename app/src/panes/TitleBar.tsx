import { getCurrentWindow } from '@tauri-apps/api/window';
import type { ReactNode } from 'react';
import { isTauriRuntime } from '../ipc/client';
import { useEditorUiStore } from '../stores/editorUiStore';
import { useModeStore } from '../stores/modeStore';
import { usePageStore } from '../stores/pageStore';

interface TitleBarProps {
  onBack?: (() => void) | undefined;
  onForward?: (() => void) | undefined;
}

interface BarButtonProps {
  label: string;
  testId: string;
  disabled?: boolean;
  hoverClass?: string;
  onClick: () => void;
  children: ReactNode;
}

function BarButton({
  label,
  testId,
  disabled = false,
  hoverClass = 'hover:bg-[var(--bg-hover)]',
  onClick,
  children,
}: BarButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-testid={testId}
      disabled={disabled}
      onClick={onClick}
      className={`h-full w-[46px] flex items-center justify-center bg-transparent border-0 text-[var(--text)] disabled:opacity-30 ${hoverClass}`}
    >
      {children}
    </button>
  );
}

function runOnWindow(
  action: (win: ReturnType<typeof getCurrentWindow>) => Promise<void>,
): void {
  if (isTauriRuntime()) {
    void action(getCurrentWindow());
  }
}

export function TitleBar({ onBack, onForward }: TitleBarProps) {
  const pageTitle = usePageStore((state) => state.activePage?.title ?? '');
  const openSearch = () => useEditorUiStore.getState().setSearchModalOpen(true);

  return (
    <header
      data-testid="title-bar"
      data-tauri-drag-region
      className="h-[40px] shrink-0 flex items-center bg-[var(--bg-titlebar)] select-none"
    >
      <div
        data-tauri-drag-region
        className="w-[180px] shrink-0 pl-3 flex items-center gap-1"
      >
        <img
          data-tauri-drag-region
          data-testid="app-icon"
          src="/sumi-logo.svg"
          alt=""
          aria-hidden="true"
          width={18}
          height={18}
          className="w-[18px] h-[18px] shrink-0 rounded-[4px]"
        />
        <button
          type="button"
          aria-label="Toggle panes"
          title="Toggle panes (Ctrl+Shift+S)"
          data-testid="hamburger-btn"
          onClick={() => useModeStore.getState().toggleSidebar()}
          className="w-[28px] h-[28px] flex items-center justify-center rounded-[4px] bg-transparent border-0 text-[var(--text)] hover:bg-[var(--bg-hover)]"
        >
          <svg
            aria-hidden="true"
            width="14"
            height="14"
            viewBox="0 0 14 14"
            stroke="currentColor"
          >
            <path d="M1 3h12M1 7h12M1 11h12" />
          </svg>
        </button>
        <button
          type="button"
          aria-label="Back"
          title="Back"
          data-testid="nav-back-btn"
          disabled={onBack === undefined}
          onClick={() => onBack?.()}
          className="w-[28px] h-[28px] flex items-center justify-center rounded-[4px] bg-transparent border-0 text-[var(--text)] disabled:opacity-30 hover:bg-[var(--bg-hover)]"
        >
          ←
        </button>
        <button
          type="button"
          aria-label="Forward"
          title="Forward"
          data-testid="nav-forward-btn"
          disabled={onForward === undefined}
          onClick={() => onForward?.()}
          className="w-[28px] h-[28px] flex items-center justify-center rounded-[4px] bg-transparent border-0 text-[var(--text)] disabled:opacity-30 hover:bg-[var(--bg-hover)]"
        >
          →
        </button>
      </div>

      <span
        data-tauri-drag-region
        data-testid="titlebar-page-title"
        className="shrink-0 max-w-[260px] truncate text-[12px] text-[var(--text-muted)]"
      >
        {pageTitle ? `${pageTitle} - Sumi` : 'Sumi'}
      </span>
      <div
        data-tauri-drag-region
        className="flex-1 min-w-0 flex items-center justify-center"
      >
        <button
          type="button"
          data-testid="titlebar-search"
          aria-label="Search"
          onClick={openSearch}
          className="w-[460px] max-w-full h-[28px] px-3 flex items-center gap-2 rounded-[4px] border border-[#3a3a3a] bg-transparent text-[13px] text-[var(--text-muted)] text-left cursor-text"
        >
          <svg
            aria-hidden="true"
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
          >
            <circle cx="6.5" cy="6.5" r="4.5" />
            <path d="M10 10l4 4" />
          </svg>
          <span>Search</span>
        </button>
      </div>

      <div
        data-tauri-drag-region
        className="w-[180px] shrink-0 h-full flex justify-end"
      >
        <BarButton
          label="Minimize"
          testId="window-minimize"
          onClick={() => runOnWindow((win) => win.minimize())}
        >
          <svg
            aria-hidden="true"
            width="10"
            height="10"
            viewBox="0 0 10 10"
            stroke="currentColor"
          >
            <path d="M0 5h10" />
          </svg>
        </BarButton>
        <BarButton
          label="Maximize"
          testId="window-maximize"
          onClick={() => runOnWindow((win) => win.toggleMaximize())}
        >
          <svg
            aria-hidden="true"
            width="10"
            height="10"
            viewBox="0 0 10 10"
            fill="none"
            stroke="currentColor"
          >
            <rect x="0.5" y="0.5" width="9" height="9" />
          </svg>
        </BarButton>
        <BarButton
          label="Close"
          testId="window-close"
          hoverClass="hover:bg-[#C42B1C]"
          onClick={() => runOnWindow((win) => win.close())}
        >
          <svg
            aria-hidden="true"
            width="10"
            height="10"
            viewBox="0 0 10 10"
            stroke="currentColor"
          >
            <path d="M0 0l10 10M10 0L0 10" />
          </svg>
        </BarButton>
      </div>
    </header>
  );
}
