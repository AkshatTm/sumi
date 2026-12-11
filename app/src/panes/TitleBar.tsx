import { getCurrentWindow } from '@tauri-apps/api/window';
import { type ReactNode, useSyncExternalStore } from 'react';
import { AtelierKeycap } from '../components/AtelierModal';
import { isTauriRuntime } from '../ipc/client';
import { getEffectiveShortcut, subscribeKeymap } from '../settings/keymapStore';
import { useEditorUiStore } from '../stores/editorUiStore';
import { useModeStore } from '../stores/modeStore';
import { usePageStore } from '../stores/pageStore';
import {
  BackArrowIcon,
  CloseWinIcon,
  ForwardArrowIcon,
  MaximizeWinIcon,
  MinimizeWinIcon,
  SearchIcon,
  SidebarIcon,
} from '../theme/icons';

interface TitleBarProps {
  onBack?: (() => void) | undefined;
  onForward?: (() => void) | undefined;
}

interface BarButtonProps {
  label: string;
  testId: string;
  disabled?: boolean | undefined;
  hoverClass?: string | undefined;
  onClick: () => void;
  children: ReactNode;
}

function BarButton({
  label,
  testId,
  disabled = false,
  hoverClass = 'hover:bg-[var(--bg-hover)] hover:text-[var(--text)]',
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
      className={`h-full w-[46px] flex items-center justify-center bg-transparent border-0 text-[var(--text-muted)] disabled:opacity-30 transition-[background-color,color,transform] duration-[140ms] ease-[var(--ease-atelier)] enabled:active:scale-[0.97] ${hoverClass}`}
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

function getSearchShortcut(): string {
  return getEffectiveShortcut('nav.searchAll') || 'Ctrl+Shift+F';
}

export function TitleBar({ onBack, onForward }: TitleBarProps) {
  const pageTitle = usePageStore((state) => state.activePage?.title ?? '');
  const searchShortcut = useSyncExternalStore(
    subscribeKeymap,
    getSearchShortcut,
  );
  const openSearch = () => useEditorUiStore.getState().setSearchModalOpen(true);

  return (
    <header
      data-testid="title-bar"
      data-tauri-drag-region
      className="h-[40px] shrink-0 grid grid-cols-[minmax(138px,1fr)_minmax(200px,420px)_minmax(138px,1fr)] items-center bg-[var(--bg-titlebar)] border-b border-[var(--line)] select-none"
    >
      <div
        data-tauri-drag-region
        className="min-w-0 pl-3 pr-3 flex items-center gap-2"
      >
        <div
          data-tauri-drag-region
          className="shrink-0 flex items-center gap-1"
        >
          <img
            data-tauri-drag-region
            data-testid="app-icon"
            src="/sumi-logo.svg"
            alt=""
            aria-hidden="true"
            width={18}
            height={18}
            className="w-[18px] h-[18px] shrink-0 rounded-[4px] mr-1"
          />
          <button
            type="button"
            aria-label="Toggle panes"
            title="Toggle panes (Ctrl+Shift+S)"
            data-testid="hamburger-btn"
            onClick={() => useModeStore.getState().toggleSidebar()}
            className="w-[28px] h-[28px] flex items-center justify-center rounded-[6px] bg-transparent border-0 text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--bg-hover)] transition-[background-color,color,transform] duration-[140ms] ease-[var(--ease-atelier)] active:scale-[0.97]"
          >
            <SidebarIcon size={15} />
          </button>
          <button
            type="button"
            aria-label="Back"
            title="Back"
            data-testid="nav-back-btn"
            disabled={onBack === undefined}
            onClick={() => onBack?.()}
            className="w-[28px] h-[28px] flex items-center justify-center rounded-[6px] bg-transparent border-0 text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-30 hover:bg-[var(--bg-hover)] disabled:hover:bg-transparent transition-[background-color,color,transform] duration-[140ms] ease-[var(--ease-atelier)] enabled:active:scale-[0.97]"
          >
            <BackArrowIcon size={15} />
          </button>
          <button
            type="button"
            aria-label="Forward"
            title="Forward"
            data-testid="nav-forward-btn"
            disabled={onForward === undefined}
            onClick={() => onForward?.()}
            className="w-[28px] h-[28px] flex items-center justify-center rounded-[6px] bg-transparent border-0 text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-30 hover:bg-[var(--bg-hover)] disabled:hover:bg-transparent transition-[background-color,color,transform] duration-[140ms] ease-[var(--ease-atelier)] enabled:active:scale-[0.97]"
          >
            <ForwardArrowIcon size={15} />
          </button>
        </div>

        <span
          data-tauri-drag-region
          data-testid="titlebar-page-title"
          className="min-w-0 truncate text-[12px] text-[var(--text-muted)]"
        >
          {pageTitle ? `${pageTitle} - Sumi` : 'Sumi'}
        </span>
      </div>

      <div
        data-tauri-drag-region
        className="min-w-0 px-2 flex items-center justify-center"
      >
        <button
          type="button"
          data-testid="titlebar-search"
          aria-label="Search notes"
          onClick={openSearch}
          className="w-full h-[28px] px-2.5 flex items-center justify-between gap-2 rounded-[6px] bg-[var(--bg-pane2)]/70 hover:bg-[var(--bg-hover)] border border-[var(--line)] hover:border-[var(--line-strong)] text-[12px] text-[var(--text-muted)] hover:text-[var(--text)] text-left cursor-pointer transition-[background-color,color,border-color,transform] duration-[140ms] ease-[var(--ease-atelier)] active:scale-[0.99]"
        >
          <span className="min-w-0 flex items-center gap-2">
            <SearchIcon
              size={13}
              className="shrink-0 text-[var(--text-faint)]"
            />
            <span className="truncate">Search notes…</span>
          </span>
          <AtelierKeycap chord={searchShortcut} />
        </button>
      </div>

      <div
        data-tauri-drag-region
        className="h-full flex items-center justify-end"
      >
        <BarButton
          label="Minimize"
          testId="window-minimize"
          onClick={() => runOnWindow((win) => win.minimize())}
        >
          <MinimizeWinIcon />
        </BarButton>
        <BarButton
          label="Maximize"
          testId="window-maximize"
          onClick={() => runOnWindow((win) => win.toggleMaximize())}
        >
          <MaximizeWinIcon />
        </BarButton>
        <BarButton
          label="Close"
          testId="window-close"
          hoverClass="hover:bg-[#C42B1C] hover:text-white"
          onClick={() => runOnWindow((win) => win.close())}
        >
          <CloseWinIcon />
        </BarButton>
      </div>
    </header>
  );
}
