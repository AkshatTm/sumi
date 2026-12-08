import { TextSelection } from '@tiptap/pm/state';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEditorUiStore } from '../stores/editorUiStore';
import { useInkStore } from '../stores/inkStore';
import { usePageStore } from '../stores/pageStore';
import { scrollElementIntoViewSafe } from './pageCatalog';

export interface TocModalProps {
  open: boolean;
  onClose: () => void;
}

interface TocHeadingItem {
  blockId: string;
  level: 1 | 2;
  text: string;
  pos: number;
}

export function TocModal({ open, onClose }: TocModalProps) {
  const editor = useEditorUiStore((state) => state.activeEditor);
  const setHighlightedBlockId = useEditorUiStore(
    (state) => state.setHighlightedBlockId,
  );
  const docJson = usePageStore((state) => state.activePage?.docJson ?? '');
  const words = useInkStore((state) => state.words);

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const headings = useMemo<TocHeadingItem[]>(() => {
    if (!open || !editor) {
      return [];
    }
    void docJson;
    const result: TocHeadingItem[] = [];
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name !== 'paragraph') {
        return true;
      }
      const rawLevel = Number(node.attrs.level ?? 1);
      const tocLevel = rawLevel === 3 ? 1 : rawLevel === 2 ? 2 : null;
      if (tocLevel === null) {
        return false;
      }
      const blockId =
        typeof node.attrs.id === 'string' && node.attrs.id.length > 0
          ? node.attrs.id
          : `block-${result.length}`;
      const parts: string[] = [];
      node.forEach((child) => {
        if (child.isText && child.text) {
          parts.push(child.text);
        } else if (child.type.name === 'inkWord') {
          const id = typeof child.attrs.id === 'string' ? child.attrs.id : '';
          const recognized =
            id.length > 0 ? (words.get(id)?.recognizedText ?? '') : '';
          if (recognized.trim().length > 0) {
            parts.push(recognized.trim());
          }
        }
      });
      const text = parts.join(' ').replace(/\s+/g, ' ').trim();
      result.push({
        blockId,
        level: tocLevel,
        text:
          text.length > 0
            ? text
            : tocLevel === 1
              ? 'Untitled heading'
              : 'Untitled sub-heading',
        pos,
      });
      return false;
    });
    return result;
  }, [open, editor, docJson, words]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length === 0) {
      return headings;
    }
    return headings.filter((h) => h.text.toLowerCase().includes(q));
  }, [headings, query]);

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

  const jumpToHeading = useCallback(
    (item: TocHeadingItem) => {
      onClose();
      if (editor && !editor.isDestroyed) {
        const targetPos = Math.min(item.pos + 1, editor.state.doc.content.size);
        const tr = editor.state.tr
          .setSelection(TextSelection.near(editor.state.doc.resolve(targetPos)))
          .setMeta('addToHistory', false);
        editor.view.dispatch(tr);
        editor.commands.focus();
      }
      setHighlightedBlockId(item.blockId);
      const blockEl = document.querySelector(
        `[data-block-id="${item.blockId}"]`,
      );
      scrollElementIntoViewSafe(blockEl);
    },
    [editor, onClose, setHighlightedBlockId],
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
          jumpToHeading(chosen);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, filtered, selectedIndex, onClose, jumpToHeading]);

  if (!open) {
    return null;
  }

  return (
    <div
      data-testid="toc-modal-backdrop"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[20vh]"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close table of contents"
        onClick={onClose}
        className="fixed inset-0 border-0 p-0 bg-[rgba(14,15,17,0.72)] cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Table of contents"
        data-testid="toc-modal"
        style={{ width: '560px', maxWidth: 'calc(100vw - 32px)' }}
        className="relative z-10 rounded-[8px] border border-[var(--line)] bg-[var(--bg-raised)] text-[var(--text)] overflow-hidden"
      >
        <div className="border-b border-[var(--line)] px-3 py-2">
          <input
            ref={inputRef}
            type="text"
            data-testid="toc-modal-input"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelectedIndex(0);
            }}
            placeholder="Filter headings…"
            className="w-full bg-transparent border-0 p-0 text-[14px] text-[var(--text)] placeholder:text-[var(--text-faint)] focus:outline-none"
          />
        </div>

        <div
          ref={listRef}
          data-testid="toc-modal-list"
          className="max-h-[340px] overflow-y-auto p-1.5 flex flex-col gap-0.5"
        >
          {filtered.length === 0 ? (
            <div className="px-3 py-6 text-center text-[13px] text-[var(--text-muted)]">
              No headings on this page. Use Ctrl+3 or Ctrl+4 to add headings.
            </div>
          ) : (
            filtered.map((item, index) => {
              const isSelected = index === selectedIndex;
              return (
                <button
                  key={`${item.blockId}-${item.pos}`}
                  type="button"
                  data-index={index}
                  data-testid={`toc-item-${item.blockId}`}
                  data-heading-level={String(item.level)}
                  onMouseEnter={() => setSelectedIndex(index)}
                  onClick={() => jumpToHeading(item)}
                  style={{
                    backgroundColor: isSelected
                      ? 'var(--bg-page)'
                      : 'transparent',
                    paddingLeft: item.level === 1 ? '10px' : '24px',
                  }}
                  className="w-full pr-2.5 py-1.5 rounded-[4px] border-0 flex items-center justify-between gap-3 text-left cursor-pointer"
                >
                  <span
                    className={
                      isSelected
                        ? 'text-[13px] text-[var(--accent)] truncate'
                        : item.level === 1
                          ? 'text-[13px] font-semibold text-[var(--text)] truncate'
                          : 'text-[13px] text-[var(--text)] truncate'
                    }
                  >
                    {item.text}
                  </span>
                  <span
                    style={{ fontFamily: 'var(--font-code)' }}
                    className="shrink-0 text-[11px] text-[var(--text-faint)]"
                  >
                    H{item.level}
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
