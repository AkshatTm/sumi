import { useCallback, useEffect, useRef, useState } from 'react';
import { CALLOUT_META, type CalloutKind } from '../editor/nodes/CalloutView';
import {
  getRecognitionStatus,
  search,
  triggerRecognitionNow,
} from '../ipc/client';
import type {
  RecognitionStatus,
  SearchHit,
  SearchMatchField,
} from '../ipc/types';
import { useEditorUiStore } from '../stores/editorUiStore';
import { usePageStore } from '../stores/pageStore';
import { scrollElementIntoViewSafe } from './pageCatalog';

export interface SearchModalProps {
  open: boolean;
  onClose: () => void;
}

const MATCH_FIELD_LABELS: Record<SearchMatchField, string> = {
  ink: 'Ink',
  code: 'Code',
  callout: 'Callout',
  title: 'Title',
  body: 'Body',
};

const CALLOUT_FILTER_OPTIONS: ReadonlyArray<{
  kind: CalloutKind;
  label: string;
  color: string;
}> = (Object.keys(CALLOUT_META) as CalloutKind[]).map((kind) => ({
  kind,
  label: CALLOUT_META[kind].label,
  color: CALLOUT_META[kind].color,
}));

export function SearchModal({ open, onClose }: SearchModalProps) {
  const openPage = usePageStore((state) => state.openPage);
  const refreshActiveRecognition = usePageStore(
    (state) => state.refreshActiveRecognition,
  );
  const setHighlightedBlockId = useEditorUiStore(
    (state) => state.setHighlightedBlockId,
  );

  const [query, setQuery] = useState('');
  const [calloutKind, setCalloutKind] = useState<CalloutKind | null>(null);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [recognitionStatus, setRecognitionStatus] =
    useState<RecognitionStatus | null>(null);
  const [reindexing, setReindexing] = useState(false);

  const requestSeqRef = useRef(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const executeSearch = useCallback(
    async (q: string, kind: CalloutKind | null) => {
      const trimmed = q.trim();
      if (trimmed.length === 0 && kind === null) {
        setHits([]);
        setLoading(false);
        return;
      }
      const seq = ++requestSeqRef.current;
      setLoading(true);
      try {
        const result = await search(trimmed, kind);
        if (seq !== requestSeqRef.current) {
          return;
        }
        setHits(result);
        setSelectedIndex(0);
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (!open) {
      requestSeqRef.current += 1;
      setQuery('');
      setCalloutKind(null);
      setHits([]);
      setSelectedIndex(0);
      setLoading(false);
      return;
    }
    inputRef.current?.focus();
    void getRecognitionStatus()
      .then((status) => {
        setRecognitionStatus(status);
      })
      .catch(() => {
        setRecognitionStatus({
          available: false,
          pendingCount: 0,
          message: 'Handwriting recognition status unavailable',
        });
      });
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const timer = window.setTimeout(() => {
      void executeSearch(query, calloutKind);
    }, 150);
    return () => {
      window.clearTimeout(timer);
    };
  }, [open, query, calloutKind, executeSearch]);

  useEffect(() => {
    if (!open || !listRef.current) {
      return;
    }
    const chosen = listRef.current.querySelector<HTMLElement>(
      `[data-index="${selectedIndex}"]`,
    );
    scrollElementIntoViewSafe(chosen);
  }, [open, selectedIndex]);

  const handleOpenHit = useCallback(
    async (hit: SearchHit) => {
      onClose();
      await openPage(hit.pageId);
      if (hit.blockId !== null) {
        setHighlightedBlockId(hit.blockId);
      }
    },
    [onClose, openPage, setHighlightedBlockId],
  );

  const handleReindex = async () => {
    setReindexing(true);
    try {
      await triggerRecognitionNow(null);
      await refreshActiveRecognition();
      const status = await getRecognitionStatus();
      setRecognitionStatus(status);
      await executeSearch(query, calloutKind);
    } finally {
      setReindexing(false);
    }
  };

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
      if (hits.length === 0) {
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        event.stopPropagation();
        setSelectedIndex((prev) => (prev + 1) % hits.length);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        setSelectedIndex((prev) => (prev - 1 + hits.length) % hits.length);
      } else if (event.key === 'Enter') {
        const chosen = hits[selectedIndex];
        if (chosen) {
          event.preventDefault();
          event.stopPropagation();
          void handleOpenHit(chosen);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, hits, selectedIndex, onClose, handleOpenHit]);

  if (!open) {
    return null;
  }

  return (
    <div
      data-testid="search-modal-backdrop"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[20vh]"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close global search"
        onClick={onClose}
        className="fixed inset-0 border-0 p-0 bg-[rgba(14,15,17,0.72)] cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search all notebooks"
        data-testid="search-modal"
        style={{ width: '560px', maxWidth: 'calc(100vw - 32px)' }}
        className="relative z-10 rounded-[8px] border border-[var(--line)] bg-[var(--bg-raised)] text-[var(--text)] overflow-hidden"
      >
        <div className="border-b border-[var(--line)] px-3 py-2 flex items-center gap-2">
          <input
            ref={inputRef}
            type="text"
            data-testid="search-modal-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search all notebooks (text, code, callouts, ink)…"
            className="flex-1 min-w-0 bg-transparent border-0 p-0 text-[14px] text-[var(--text)] placeholder:text-[var(--text-faint)] focus:outline-none"
          />
          {loading && (
            <span className="shrink-0 text-[12px] text-[var(--text-faint)]">
              Searching…
            </span>
          )}
        </div>

        <div
          data-testid="search-callout-filters"
          className="px-3 py-2 border-b border-[var(--line)] flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            data-testid="search-filter-all"
            onClick={() => setCalloutKind(null)}
            className="px-2 py-0.5 rounded-[4px] text-[12px] cursor-pointer"
            style={{
              backgroundColor:
                calloutKind === null ? 'var(--bg-page)' : 'transparent',
              border:
                calloutKind === null
                  ? '1px solid var(--accent)'
                  : '1px solid var(--line)',
              color:
                calloutKind === null ? 'var(--accent)' : 'var(--text-muted)',
            }}
          >
            All
          </button>
          {CALLOUT_FILTER_OPTIONS.map((opt) => {
            const active = calloutKind === opt.kind;
            return (
              <button
                key={opt.kind}
                type="button"
                data-testid={`search-filter-${opt.kind}`}
                onClick={() =>
                  setCalloutKind((prev) =>
                    prev === opt.kind ? null : opt.kind,
                  )
                }
                className="px-2 py-0.5 rounded-[4px] text-[12px] cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--bg-page)' : 'transparent',
                  border: active
                    ? `1px solid ${opt.color}`
                    : '1px solid var(--line)',
                  color: active ? opt.color : 'var(--text-muted)',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div
          ref={listRef}
          data-testid="search-modal-results"
          className="max-h-[320px] overflow-y-auto p-1.5 flex flex-col gap-0.5"
        >
          {query.trim().length === 0 && calloutKind === null ? (
            <div className="px-3 py-6 text-center text-[13px] text-[var(--text-muted)]">
              Type to search across all notebooks or pick a callout filter.
            </div>
          ) : hits.length === 0 && !loading ? (
            <div className="px-3 py-6 text-center text-[13px] text-[var(--text-muted)]">
              No matching notes found.
            </div>
          ) : (
            hits.map((hit, index) => {
              const isSelected = index === selectedIndex;
              return (
                <button
                  key={`${hit.pageId}-${hit.blockId ?? index}`}
                  type="button"
                  data-index={index}
                  data-testid={`search-hit-${hit.pageId}-${index}`}
                  data-matched-field={hit.matchedField}
                  onMouseEnter={() => setSelectedIndex(index)}
                  onClick={() => void handleOpenHit(hit)}
                  style={{
                    backgroundColor: isSelected
                      ? 'var(--bg-page)'
                      : 'transparent',
                  }}
                  className="w-full px-2.5 py-2 rounded-[4px] border-0 flex flex-col gap-1 text-left cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span
                      className={
                        isSelected
                          ? 'text-[13px] font-medium text-[var(--accent)] truncate'
                          : 'text-[13px] font-medium text-[var(--text)] truncate'
                      }
                    >
                      {hit.title || 'Untitled'}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[12px] text-[var(--text-faint)]">
                        {hit.notebookName} · {hit.sectionName}
                      </span>
                      <span
                        data-testid={`search-hit-badge-${hit.matchedField}`}
                        style={{ fontFamily: 'var(--font-code)' }}
                        className="px-1.5 py-0.5 rounded-[4px] border border-[var(--line)] bg-[var(--bg-code)] text-[12px] text-[var(--accent)]"
                      >
                        {MATCH_FIELD_LABELS[hit.matchedField]}
                      </span>
                    </div>
                  </div>
                  {hit.snippet.length > 0 && (
                    <span className="text-[12px] text-[var(--text-muted)] truncate w-full">
                      {hit.snippet}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>

        <footer className="px-3 py-1.5 border-t border-[var(--line)] bg-[var(--bg-page)] flex items-center justify-between gap-3 text-[12px] text-[var(--text-muted)]">
          <span data-testid="search-recognition-status" className="truncate">
            {recognitionStatus === null
              ? 'Handwriting: checking…'
              : recognitionStatus.available
                ? `Handwriting: ${recognitionStatus.pendingCount} pending`
                : `Unavailable: ${recognitionStatus.message ?? 'Windows ink recognizer unavailable'}`}
          </span>
          <button
            type="button"
            data-testid="search-reindex-btn"
            disabled={reindexing}
            onClick={() => void handleReindex()}
            className="shrink-0 px-2 py-0.5 rounded-[4px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--accent)] disabled:opacity-50 cursor-pointer"
          >
            {reindexing ? 'Indexing…' : 'Re-index'}
          </button>
        </footer>
      </div>
    </div>
  );
}
