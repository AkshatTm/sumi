import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useHistoryStore } from '../navigation/historyStore';
import { usePageStore } from '../stores/pageStore';
import { useTreeStore } from '../stores/treeStore';
import { SearchIcon } from '../theme/icons';
import { AtelierModal } from './AtelierModal';
import {
  buildPageCatalog,
  fuzzyMatchScore,
  type PageCatalogItem,
  scrollElementIntoViewSafe,
} from './pageCatalog';

export interface QuickSwitcherProps {
  open: boolean;
  onClose: () => void;
}

export function QuickSwitcher({ open, onClose }: QuickSwitcherProps) {
  const notebooks = useTreeStore((state) => state.notebooks);
  const activePageId = usePageStore((state) => state.activePage?.id ?? null);
  const openPage = usePageStore((state) => state.openPage);
  const recentIds = useHistoryStore((state) => state.recent);

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const allPages = useMemo(() => buildPageCatalog(notebooks), [notebooks]);

  const recentItems = useMemo(() => {
    const byId = new Map(allPages.map((item) => [item.pageId, item]));
    return recentIds.flatMap((id) => {
      const item = byId.get(id);
      return item === undefined ? [] : [item];
    });
  }, [allPages, recentIds]);

  const filtered = useMemo(() => {
    const trimmed = query.trim();
    if (trimmed.length === 0) {
      const recentSet = new Set(recentItems.map((item) => item.pageId));
      return [
        ...recentItems,
        ...allPages.filter((item) => !recentSet.has(item.pageId)),
      ];
    }
    const scored: Array<{ item: PageCatalogItem; score: number }> = [];
    for (const item of allPages) {
      const score = fuzzyMatchScore(
        trimmed,
        item.title,
        `${item.notebookName} ${item.sectionName}`,
      );
      if (score !== null) {
        scored.push({ item, score });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.map((entry) => entry.item);
  }, [allPages, query, recentItems]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setSelectedIndex(0);
      return;
    }
    setSelectedIndex(0);
    inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (selectedIndex >= filtered.length && filtered.length > 0) {
      setSelectedIndex(0);
    }
  }, [filtered.length, selectedIndex]);

  useEffect(() => {
    if (!open || !listRef.current) {
      return;
    }
    const chosen = listRef.current.querySelector<HTMLElement>(
      `[data-index="${selectedIndex}"]`,
    );
    scrollElementIntoViewSafe(chosen);
  }, [open, selectedIndex]);

  const showRecent = query.trim().length === 0 && recentItems.length > 0;

  const handleSelectPage = useCallback(
    async (item: PageCatalogItem) => {
      onClose();
      await openPage(item.pageId);
    },
    [onClose, openPage],
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (filtered.length === 0) {
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        event.stopPropagation();
        setSelectedIndex((prev) => (prev + 1) % filtered.length);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        setSelectedIndex(
          (prev) => (prev - 1 + filtered.length) % filtered.length,
        );
      } else if (event.key === 'Enter') {
        const chosen = filtered[selectedIndex];
        if (chosen) {
          event.preventDefault();
          event.stopPropagation();
          void handleSelectPage(chosen);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, filtered, selectedIndex, handleSelectPage]);

  if (!open) {
    return null;
  }

  return (
    <AtelierModal
      open={open}
      onClose={onClose}
      ariaLabel="Quick switcher"
      testId="quick-switcher-modal"
      backdropTestId="quick-switcher-backdrop"
      width="560px"
      topOffset="pt-[18vh]"
      closeLabel="Close quick switcher"
    >
      <div className="px-3.5 py-2.5 border-b border-[var(--line)] focus-within:border-[var(--accent)] flex items-center gap-2.5 transition-colors duration-[140ms]">
        <SearchIcon size={15} className="shrink-0 text-[var(--text-faint)]" />
        <input
          ref={inputRef}
          type="text"
          data-testid="quick-switcher-input"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelectedIndex(0);
          }}
          placeholder="Jump to page…"
          className="w-full bg-transparent border-0 p-0 text-[14px] text-[var(--text)] placeholder:text-[var(--text-faint)] outline-none focus:outline-none focus-visible:outline-none"
        />
      </div>

      <div
        ref={listRef}
        data-testid="quick-switcher-list"
        className="max-h-[360px] overflow-y-auto p-1.5 flex flex-col gap-0.5"
      >
        {filtered.length === 0 ? (
          <div className="px-3 py-6 text-center text-[13px] text-[var(--text-muted)]">
            No matching pages.
          </div>
        ) : (
          filtered.map((item, index) => {
            const isSelected = index === selectedIndex;
            const isCurrent = item.pageId === activePageId;
            const groupLabel = !showRecent
              ? null
              : index === 0
                ? 'Recent'
                : index === recentItems.length
                  ? 'All pages'
                  : null;
            return (
              <Fragment key={item.pageId}>
                {groupLabel !== null && (
                  <div
                    data-testid={`quick-switcher-group-${groupLabel}`}
                    className="px-2.5 pt-1.5 pb-0.5 text-[11px] font-medium text-[var(--text-faint)]"
                  >
                    {groupLabel}
                  </div>
                )}
                <button
                  type="button"
                  data-index={index}
                  data-testid={`quick-switcher-item-${item.pageId}`}
                  data-selected={isSelected ? 'true' : 'false'}
                  onMouseEnter={() => setSelectedIndex(index)}
                  onClick={() => void handleSelectPage(item)}
                  className={`w-full px-2.5 py-1.5 rounded-[6px] border-0 flex items-center justify-between gap-3 text-left cursor-pointer transition-colors duration-[120ms] ${
                    isSelected
                      ? 'bg-[var(--bg-selected)] text-[var(--text)]'
                      : 'bg-transparent hover:bg-[var(--bg-hover)] text-[var(--text)]'
                  }`}
                >
                  <span
                    className={`text-[13px] truncate ${
                      isSelected
                        ? 'font-medium text-[var(--text)]'
                        : 'text-[var(--text)]'
                    }`}
                  >
                    {item.title}
                    {isCurrent ? (
                      <span className="text-[var(--accent)]"> (current)</span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-[12px] text-[var(--text-muted)] truncate">
                    {item.notebookName} · {item.sectionName}
                  </span>
                </button>
              </Fragment>
            );
          })
        )}
      </div>
    </AtelierModal>
  );
}
