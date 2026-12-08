import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEditorUiStore } from '../stores/editorUiStore';
import { usePageStore } from '../stores/pageStore';
import { useTreeStore } from '../stores/treeStore';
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
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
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
  }, [open, filtered, selectedIndex, onClose, insertLinkToPage]);

  if (!open) {
    return null;
  }

  return (
    <div
      data-testid="page-link-modal-backdrop"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[20vh]"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close insert page link"
        onClick={onClose}
        className="fixed inset-0 border-0 p-0 bg-[rgba(14,15,17,0.72)] cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Insert page link"
        data-testid="page-link-modal"
        style={{ width: '560px', maxWidth: 'calc(100vw - 32px)' }}
        className="relative z-10 rounded-[8px] border border-[var(--line)] bg-[var(--bg-raised)] text-[var(--text)] overflow-hidden"
      >
        <div className="border-b border-[var(--line)] px-3 py-2">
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
            className="w-full bg-transparent border-0 p-0 text-[14px] text-[var(--text)] placeholder:text-[var(--text-faint)] focus:outline-none"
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
                  style={{
                    backgroundColor: isSelected
                      ? 'var(--bg-page)'
                      : 'transparent',
                  }}
                  className="w-full px-2.5 py-1.5 rounded-[6px] border-0 flex items-center justify-between gap-3 text-left cursor-pointer"
                >
                  <span
                    className={
                      isSelected
                        ? 'text-[13px] text-[var(--accent)] truncate'
                        : 'text-[13px] text-[var(--text)] truncate'
                    }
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
      </div>
    </div>
  );
}
