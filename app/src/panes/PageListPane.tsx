import {
  observeElementRect as defaultObserveElementRect,
  useVirtualizer,
} from '@tanstack/react-virtual';
import { useMemo, useRef, useState } from 'react';
import {
  duplicatePageAndOpen,
  movePageAndKeepOpen,
  usePageActionsStore,
} from '../page/pageActions';
import { usePageMetaStore } from '../stores/pageMetaStore';
import { usePageStore } from '../stores/pageStore';
import { useTreeStore } from '../stores/treeStore';
import { ContextMenu, MenuItem } from './ContextMenu';
import {
  type PageSort,
  resolveSelection,
  sortPages,
  useLayoutStore,
} from './layoutStore';
import { ResizablePane } from './ResizablePane';

const ROW_HEIGHT = 32;
const DEFAULT_WIDTH = 260;
const FALLBACK_RECT = { width: DEFAULT_WIDTH, height: 560 };

const SORT_OPTIONS: { value: PageSort; label: string }[] = [
  { value: 'manual', label: 'Manual' },
  { value: 'created', label: 'Date created' },
  { value: 'modified', label: 'Date modified' },
  { value: 'title', label: 'Title' },
];

interface PageListPaneProps {
  open: boolean;
}

interface PageMenu {
  id: string;
  title: string;
  x: number;
  y: number;
}

function isPageSort(value: string): value is PageSort {
  return SORT_OPTIONS.some((option) => option.value === value);
}

export function PageListPane({ open }: PageListPaneProps) {
  const notebooks = useTreeStore((state) => state.notebooks);
  const createPage = useTreeStore((state) => state.createPage);
  const renameNode = useTreeStore((state) => state.renameNode);
  const trashPage = useTreeStore((state) => state.trashPage);
  const ensureDefaultSection = useTreeStore(
    (state) => state.ensureDefaultSection,
  );
  const activePageId = usePageStore((state) => state.activePage?.id ?? null);
  const openPage = usePageStore((state) => state.openPage);

  const selectedNotebookId = useLayoutStore(
    (state) => state.selectedNotebookId,
  );
  const selectedSectionId = useLayoutStore((state) => state.selectedSectionId);
  const pageSort = useLayoutStore((state) => state.pageSort);
  const setPageSort = useLayoutStore((state) => state.setPageSort);

  const starred = usePageMetaStore((state) => state.starred);
  const starredOnly = usePageMetaStore((state) => state.starredOnly);
  const toggleStar = usePageMetaStore((state) => state.toggleStar);
  const toggleStarredOnly = usePageMetaStore(
    (state) => state.toggleStarredOnly,
  );
  const movePicker = usePageActionsStore((state) => state.movePicker);
  const openMovePicker = usePageActionsStore((state) => state.openMovePicker);
  const closeMovePicker = usePageActionsStore((state) => state.closeMovePicker);

  const moveTargets = movePicker
    ? notebooks.flatMap((notebook) =>
        notebook.sections
          .filter(
            (candidate) =>
              !candidate.pages.some((page) => page.id === movePicker.pageId),
          )
          .map((section) => ({ notebookName: notebook.name, section })),
      )
    : [];

  const [menu, setMenu] = useState<PageMenu | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const { section } = resolveSelection(
    notebooks,
    selectedNotebookId,
    selectedSectionId,
  );

  const pages = useMemo(() => {
    const source = starredOnly
      ? notebooks.flatMap((notebook) =>
          notebook.sections.flatMap((candidate) =>
            candidate.pages.filter((page) => starred[page.id] === true),
          ),
        )
      : (section?.pages ?? []);
    return sortPages(source, pageSort);
  }, [notebooks, section, pageSort, starredOnly, starred]);

  const virtualizer = useVirtualizer({
    count: pages.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 6,
    getItemKey: (index) => pages[index]?.id ?? index,
    initialRect: FALLBACK_RECT,
    observeElementRect: (instance, cb) =>
      defaultObserveElementRect(instance, (rect) => {
        if (rect.width === 0 && rect.height === 0) {
          cb(FALLBACK_RECT);
        } else {
          cb(rect);
        }
      }),
  });

  const handleAddPage = async () => {
    const sectionId = section?.id ?? (await ensureDefaultSection());
    const pageId = await createPage(sectionId, 'Untitled');
    await openPage(pageId);
  };

  const commitRename = async () => {
    const id = renamingId;
    const title = renameDraft.trim();
    setRenamingId(null);
    if (id === null || title.length === 0) {
      return;
    }
    await renameNode('page', id, title);
    if (activePageId === id) {
      await openPage(id);
    }
  };

  const handleTrash = async (pageId: string) => {
    setMenu(null);
    const wasActive = activePageId === pageId;
    await trashPage(pageId);
    if (wasActive) {
      const remaining = useTreeStore.getState().getFlatPageOrder();
      await openPage(remaining[0]?.id ?? null);
    }
  };

  return (
    <ResizablePane
      testId="page-list-pane"
      handleTestId="page-list-resize-handle"
      label="Pages"
      open={open}
      defaultWidth={DEFAULT_WIDTH}
      minWidth={200}
      maxWidth={400}
      background="var(--bg-pane2)"
    >
      <div className="h-[40px] px-2 shrink-0 flex items-center justify-between gap-2">
        <button
          type="button"
          data-testid="add-page-btn"
          onClick={() => void handleAddPage()}
          className="h-[28px] px-3 flex items-center gap-1.5 rounded-[4px] bg-transparent border border-[#4a4a4a] text-[13px] text-[var(--text)] hover:bg-[var(--bg-hover)]"
        >
          <span aria-hidden="true" className="text-[var(--accent)]">
            +
          </span>
          Add Page
        </button>
        <button
          type="button"
          data-testid="starred-filter-btn"
          aria-label="Show starred pages only"
          aria-pressed={starredOnly}
          title="Starred pages"
          onClick={toggleStarredOnly}
          style={{ color: starredOnly ? 'var(--accent)' : 'var(--text-muted)' }}
          className="h-[28px] w-[28px] flex items-center justify-center rounded-[4px] bg-transparent border border-[#4a4a4a] text-[13px] hover:bg-[var(--bg-hover)]"
        >
          <span aria-hidden="true">{starredOnly ? '\u2605' : '\u2606'}</span>
        </button>
        <label className="relative h-[28px] w-[56px] flex items-center justify-center rounded-[4px] border border-[#4a4a4a] text-[var(--text-muted)] hover:bg-[var(--bg-hover)]">
          <span aria-hidden="true" className="pointer-events-none text-[13px]">
            ⇅
          </span>
          <select
            data-testid="page-sort-select"
            aria-label="Sort pages"
            value={pageSort}
            onChange={(event) => {
              if (isPageSort(event.target.value)) {
                setPageSort(event.target.value);
              }
            }}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div
        ref={scrollRef}
        data-testid="page-list-scroll"
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden"
      >
        {pages.length === 0 ? (
          <div className="px-3 py-3 text-[12px] text-[var(--text-faint)]">
            {starredOnly ? 'No starred pages.' : 'No pages in this section.'}
          </div>
        ) : (
          <ul
            data-testid="page-list-container"
            className="m-0 p-0 list-none relative w-full"
            style={{ height: `${virtualizer.getTotalSize()}px` }}
          >
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const page = pages[virtualRow.index];
              if (!page) {
                return null;
              }
              const active = page.id === activePageId;
              const title = page.title || 'Untitled';
              return (
                <li
                  key={page.id}
                  data-index={virtualRow.index}
                  data-testid={`tree-page-${page.id}`}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setMenu({
                      id: page.id,
                      title,
                      x: event.clientX,
                      y: event.clientY,
                    });
                  }}
                  style={{
                    height: `${ROW_HEIGHT}px`,
                    transform: `translateY(${virtualRow.start}px)`,
                    backgroundColor: active ? 'var(--bg-selected)' : undefined,
                    fontWeight: active ? 600 : 400,
                  }}
                  className="absolute top-0 left-0 w-full flex items-center hover:bg-[var(--bg-hover)]"
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-0 bottom-0 w-[2px] bg-[var(--accent)]"
                    />
                  )}
                  {renamingId === page.id ? (
                    <input
                      type="text"
                      data-testid={`rename-input-${page.id}`}
                      value={renameDraft}
                      ref={(node) => node?.focus()}
                      onChange={(event) => setRenameDraft(event.target.value)}
                      onBlur={() => setRenamingId(null)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          void commitRename();
                        } else if (event.key === 'Escape') {
                          setRenamingId(null);
                        }
                      }}
                      className="flex-1 min-w-0 mx-2 h-[24px] px-2 rounded-[4px] border border-[var(--accent)] bg-[var(--bg-code)] text-[13px] text-[var(--text)]"
                    />
                  ) : (
                    <button
                      type="button"
                      data-testid={`tree-select-page-${page.id}`}
                      onClick={() => void openPage(page.id)}
                      onKeyDown={(event) => {
                        if (event.key === 'F2') {
                          event.preventDefault();
                          setRenamingId(page.id);
                          setRenameDraft(title);
                        }
                      }}
                      style={{
                        color: active ? 'var(--text)' : 'var(--text-muted)',
                      }}
                      className="flex-1 min-w-0 h-full px-3 text-left text-[13px] truncate bg-transparent border-0 cursor-pointer"
                    >
                      {title}
                    </button>
                  )}
                  {starred[page.id] === true && (
                    <span
                      aria-hidden="true"
                      data-testid={`page-star-${page.id}`}
                      className="shrink-0 pr-3 text-[12px] text-[var(--accent)]"
                    >
                      {'\u2605'}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {menu && (
        <ContextMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
          <MenuItem
            label="Rename"
            onSelect={() => {
              setRenamingId(menu.id);
              setRenameDraft(menu.title);
              setMenu(null);
            }}
          />
          <MenuItem
            label={starred[menu.id] === true ? 'Unstar' : 'Star'}
            onSelect={() => {
              void toggleStar(menu.id);
              setMenu(null);
            }}
          />
          <MenuItem
            label="Duplicate"
            onSelect={() => {
              void duplicatePageAndOpen(menu.id);
              setMenu(null);
            }}
          />
          <MenuItem
            label="Move to section..."
            onSelect={() => {
              openMovePicker(menu.id, menu.x, menu.y);
              setMenu(null);
            }}
          />
          <MenuItem
            label="Delete"
            danger
            onSelect={() => void handleTrash(menu.id)}
          />
        </ContextMenu>
      )}
      {movePicker && (
        <ContextMenu
          x={movePicker.x}
          y={movePicker.y}
          onClose={closeMovePicker}
        >
          {moveTargets.length === 0 ? (
            <p className="h-[32px] px-3 flex items-center text-[13px] text-[var(--text-muted)]">
              No other sections
            </p>
          ) : (
            moveTargets.map(({ notebookName, section: candidate }) => (
              <MenuItem
                key={candidate.id}
                label={`${notebookName} / ${candidate.name}`}
                onSelect={() => {
                  closeMovePicker();
                  void movePageAndKeepOpen(movePicker.pageId, candidate.id);
                }}
              />
            ))
          )}
        </ContextMenu>
      )}
    </ResizablePane>
  );
}
