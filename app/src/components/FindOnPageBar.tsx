import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collectPageFindMatches,
  FIND_HIGHLIGHT_PLUGIN_KEY,
  type PageFindMatch,
} from '../editor/extensions/FindHighlight';
import { useEditorUiStore } from '../stores/editorUiStore';
import { useInkStore } from '../stores/inkStore';
import { usePageStore } from '../stores/pageStore';
import { ChevronDownIcon, CloseIcon } from '../theme/icons';
import { scrollElementIntoViewSafe } from './pageCatalog';

function scrollMatchIntoView(match: PageFindMatch): void {
  if (typeof document === 'undefined') {
    return;
  }
  const activeMark = document.querySelector('[data-find-match="active"]');
  if (activeMark) {
    scrollElementIntoViewSafe(activeMark);
    return;
  }
  if (match.inkWordId) {
    const inkEl = document.querySelector(
      `[data-ink-word-id="${match.inkWordId}"]`,
    );
    if (inkEl) {
      scrollElementIntoViewSafe(inkEl);
      return;
    }
  }
  if (match.blockId.length > 0) {
    const blockEl = document.querySelector(
      `[data-block-id="${match.blockId}"]`,
    );
    if (blockEl) {
      scrollElementIntoViewSafe(blockEl);
    }
  }
}

export function FindOnPageBar() {
  const open = useEditorUiStore((state) => state.findBarOpen);
  const focusTick = useEditorUiStore((state) => state.findFocusTick);
  const editor = useEditorUiStore((state) => state.activeEditor);
  const closeFindBar = useEditorUiStore((state) => state.closeFindBar);

  const docJson = usePageStore((state) => state.activePage?.docJson ?? '');
  const words = useInkStore((state) => state.words);

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const matches = useMemo(() => {
    if (!open || !editor || query.trim().length === 0) {
      return [];
    }
    void docJson;
    return collectPageFindMatches(editor.state.doc, query, words);
  }, [open, editor, query, words, docJson]);

  const clampedIndex =
    matches.length === 0
      ? 0
      : ((activeIndex % matches.length) + matches.length) % matches.length;

  useEffect(() => {
    if (!open || focusTick === 0) {
      return;
    }
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
    return () => {
      window.clearTimeout(timer);
    };
  }, [open, focusTick]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) {
      return;
    }
    const tr = editor.state.tr
      .setMeta(FIND_HIGHLIGHT_PLUGIN_KEY, {
        query: open ? query : '',
        activeIndex: clampedIndex,
      })
      .setMeta('addToHistory', false);
    editor.view.dispatch(tr);
  }, [editor, open, query, clampedIndex]);

  useEffect(() => {
    if (!open || matches.length === 0) {
      return;
    }
    const currentMatch = matches[clampedIndex];
    if (currentMatch) {
      scrollMatchIntoView(currentMatch);
    }
  }, [open, matches, clampedIndex]);

  const handleClose = useCallback(() => {
    setQuery('');
    setActiveIndex(0);
    closeFindBar();
  }, [closeFindBar]);

  const stepMatch = useCallback(
    (delta: -1 | 1) => {
      if (matches.length === 0) {
        return;
      }
      setActiveIndex(
        (prev) => (prev + delta + matches.length) % matches.length,
      );
    },
    [matches.length],
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, handleClose]);

  if (!open) {
    return null;
  }

  const trimmed = query.trim();
  const statusLabel =
    trimmed.length === 0
      ? ''
      : matches.length === 0
        ? '0 of 0'
        : `Match ${clampedIndex + 1} of ${matches.length}`;

  return (
    <search
      data-testid="find-on-page-bar"
      data-sumi-pen-ignore="true"
      aria-label="Find on page"
      className="atelier-popover-surface absolute top-3 right-4 z-40 flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[12px] text-[var(--text)]"
    >
      <input
        ref={inputRef}
        type="text"
        data-testid="find-on-page-input"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActiveIndex(0);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            stepMatch(event.shiftKey ? -1 : 1);
          } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            handleClose();
          }
        }}
        placeholder="Find on page…"
        className="w-[176px] bg-[var(--bg-code)] border border-[var(--line)] rounded-[6px] px-2.5 py-1 text-[12px] text-[var(--text)] placeholder:text-[var(--text-faint)] outline-none focus:outline-none focus-visible:outline-none focus:border-[var(--accent)] transition-colors duration-[140ms]"
      />

      <span
        data-testid="find-on-page-count"
        style={{ fontFamily: 'var(--font-code)' }}
        className="min-w-[84px] text-center text-[12px] text-[var(--text-muted)] tabular-nums"
      >
        {statusLabel}
      </span>

      <button
        type="button"
        data-testid="find-on-page-prev"
        aria-label="Previous match"
        disabled={matches.length === 0}
        onClick={() => stepMatch(-1)}
        className="w-[26px] h-[26px] flex items-center justify-center rounded-[6px] border border-[var(--line)] bg-[var(--bg-page)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--line-strong)] active:scale-[0.96] disabled:opacity-40 cursor-pointer transition-[transform,color,background-color,border-color] duration-[140ms]"
      >
        <ChevronDownIcon size={14} className="rotate-180" />
      </button>

      <button
        type="button"
        data-testid="find-on-page-next"
        aria-label="Next match"
        disabled={matches.length === 0}
        onClick={() => stepMatch(1)}
        className="w-[26px] h-[26px] flex items-center justify-center rounded-[6px] border border-[var(--line)] bg-[var(--bg-page)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--line-strong)] active:scale-[0.96] disabled:opacity-40 cursor-pointer transition-[transform,color,background-color,border-color] duration-[140ms]"
      >
        <ChevronDownIcon size={14} />
      </button>

      <button
        type="button"
        data-testid="find-on-page-close"
        aria-label="Close find bar"
        onClick={handleClose}
        className="w-[26px] h-[26px] flex items-center justify-center rounded-[6px] border border-[var(--line)] bg-[var(--bg-page)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--line-strong)] active:scale-[0.96] cursor-pointer transition-[transform,color,background-color,border-color] duration-[140ms]"
      >
        <CloseIcon size={14} />
      </button>
    </search>
  );
}
