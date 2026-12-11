import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEditorUiStore } from '../stores/editorUiStore';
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

export interface PageLinkModalProps {
  open: boolean;
  onClose: () => void;
}

export function PageLinkModal({ open, onClose }: PageLinkModalProps) {
  const notebooks = useTreeStore((state) => state.notebooks);
  const activePageId = usePageStore((state) => state.activePage?.id ?? null);
  const editor = useEditorUiStore((state) => state.activeEditor);

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const allPages = useMemo(() => {
    const items = buildPageCatalog(notebooks);
    return items.sort((a, b) => {
      const aSelf = a.pageId === activePageId ? 1 : 0;
      const bSelf = b.pageId === activePageId ? 1 : 0;
      return aSelf - bSelf;
    });
  }, [notebooks, activePageId]);

  const filtered = useMemo(() => {
    const trimmed = query.trim();
    if (trimmed.length === 0) {
      return allPages;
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
  }, [allPages, query]);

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

  const insertLinkToPage = useCallback(
    (target: PageCatalogItem) => {
      onClose();
      if (!editor || editor.isDestroyed) {
        return;
      }
      const markType = editor.schema.marks.pageLink;
      if (!markType) {
        return;
      }
      const mark = markType.create({
        href: `sumi://page/${target.pageId}`,
        pageId: target.pageId,
      });
      const { state, view } = editor;
      const { selection } = state;
      const tr = state.tr;
      if (!selection.empty) {
        tr.addMark(selection.from, selection.to, mark);
      } else {
        const label = target.title || 'Untitled';
        const linkedText = state.schema.text(label, [mark]);
        tr.replaceSelectionWith(linkedText, false);
      }
      view.dispatch(tr);
      editor.commands.focus();
    },
    [editor, onClose],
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
          insertLinkToPage(chosen);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, filtered, selectedIndex, insertLinkToPage]);

  if (!open) {
    return null;
  }

  return (
    <AtelierModal
      open={open}
      onClose={onClose}
      ariaLabel="Insert page link"
      testId="page-link-modal"
      backdropTestId="page-link-modal-backdrop"
      width="560px"
      topOffset="pt-[18vh]"
      closeLabel="Close insert page link"
    >
      <div className="px-3.5 py-2.5 border-b border-[var(--line)] focus-within:border-[var(--accent)] flex items-center gap-2.5 transition-colors duration-[140ms]">
        <SearchIcon size={15} className="shrink-0 text-[var(--text-faint)]" />
        <input
          ref={inputRef}
          type="text"
          data-testid="page-link-modal-input"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelectedIndex(0);
          }}
          placeholder="Link to page…"
          className="w-full bg-transparent border-0 p-0 text-[14px] text-[var(--text)] placeholder:text-[var(--text-faint)] outline-none focus:outline-none focus-visible:outline-none"
        />
      </div>

      <div
        ref={listRef}
        data-testid="page-link-modal-list"
        className="max-h-[340px] overflow-y-auto p-1.5 flex flex-col gap-0.5"
      >
        {filtered.length === 0 ? (
          <div className="px-3 py-6 text-center text-[13px] text-[var(--text-muted)]">
            No matching pages.
          </div>
        ) : (
          filtered.map((item, index) => {
            const isSelected = index === selectedIndex;
            return (
              <button
                key={item.pageId}
                type="button"
                data-index={index}
                data-testid={`page-link-item-${item.pageId}`}
                onMouseEnter={() => setSelectedIndex(index)}
                onClick={() => insertLinkToPage(item)}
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
                </span>
                <span className="shrink-0 text-[12px] text-[var(--text-muted)] truncate">
                  {item.notebookName} · {item.sectionName}
                </span>
              </button>
            );
          })
        )}
      </div>
    </AtelierModal>
  );
}
