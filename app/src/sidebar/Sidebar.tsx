import {
  observeElementRect as defaultObserveElementRect,
  useVirtualizer,
} from '@tanstack/react-virtual';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import {
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import { isTauriRuntime } from '../ipc/client';
import type {
  NodeKind,
  NotebookNode,
  PageSummary,
  SectionNode,
} from '../ipc/types';
import { useModeStore } from '../stores/modeStore';
import { usePageStore } from '../stores/pageStore';
import { useTreeStore } from '../stores/treeStore';

const DEFAULT_SIDEBAR_WIDTH = 260;
const MIN_SIDEBAR_WIDTH = 200;
const MAX_SIDEBAR_WIDTH = 360;
const ROW_HEIGHT = 28;

type FlatRow =
  | {
      kind: 'notebook';
      id: string;
      key: string;
      notebook: NotebookNode;
      expanded: boolean;
    }
  | {
      kind: 'section';
      id: string;
      key: string;
      notebookId: string;
      section: SectionNode;
      expanded: boolean;
    }
  | {
      kind: 'page';
      id: string;
      key: string;
      notebookId: string;
      sectionId: string;
      page: PageSummary;
    };

interface DragPayload {
  kind: NodeKind;
  id: string;
  parentId: string | null;
}

function clampSidebarWidth(width: number): number {
  return Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, width));
}

function getSaveStatusLabel(status: 'saved' | 'saving' | 'error'): string {
  switch (status) {
    case 'saved':
      return 'Saved';
    case 'saving':
      return 'Saving…';
    case 'error':
      return 'Error';
  }
}

export function Sidebar() {
  const notebooks = useTreeStore((state) => state.notebooks);
  const trash = useTreeStore((state) => state.trash);
  const expandedIds = useTreeStore((state) => state.expandedIds);
  const toggleExpand = useTreeStore((state) => state.toggleExpand);
  const createNotebook = useTreeStore((state) => state.createNotebook);
  const createSection = useTreeStore((state) => state.createSection);
  const createPage = useTreeStore((state) => state.createPage);
  const renameNode = useTreeStore((state) => state.renameNode);
  const reorderNode = useTreeStore((state) => state.reorderNode);
  const deleteNotebook = useTreeStore((state) => state.deleteNotebook);
  const deleteSection = useTreeStore((state) => state.deleteSection);
  const trashPage = useTreeStore((state) => state.trashPage);
  const restorePage = useTreeStore((state) => state.restorePage);
  const purgeTrash = useTreeStore((state) => state.purgeTrash);

  const activePage = usePageStore((state) => state.activePage);
  const saveStatus = usePageStore((state) => state.saveStatus);
  const dbStatus = usePageStore((state) => state.dbStatus);
  const openPage = usePageStore((state) => state.openPage);
  const chooseDbFolder = usePageStore((state) => state.chooseDbFolder);

  const toggleWorkspaceView = useModeStore(
    (state) => state.toggleWorkspaceView,
  );
  const togglePerfOverlay = useModeStore((state) => state.togglePerfOverlay);

  const [width, setWidth] = useState(DEFAULT_SIDEBAR_WIDTH);
  const [creatingNotebook, setCreatingNotebook] = useState(false);
  const [newNotebookName, setNewNotebookName] = useState('');
  const [creatingSectionFor, setCreatingSectionFor] = useState<string | null>(
    null,
  );
  const [newSectionName, setNewSectionName] = useState('');
  const [renamingTarget, setRenamingTarget] = useState<{
    kind: NodeKind;
    id: string;
  } | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [trashOpen, setTrashOpen] = useState(false);
  const [dbPopoverOpen, setDbPopoverOpen] = useState(false);
  const [dbFolderDraft, setDbFolderDraft] = useState('');
  const [dragPayload, setDragPayload] = useState<DragPayload | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  const flatRows = useMemo<FlatRow[]>(() => {
    const rows: FlatRow[] = [];
    for (const nb of notebooks) {
      const nbExpanded = expandedIds.has(nb.id);
      rows.push({
        kind: 'notebook',
        id: nb.id,
        key: `notebook:${nb.id}`,
        notebook: nb,
        expanded: nbExpanded,
      });
      if (!nbExpanded) {
        continue;
      }
      for (const sec of nb.sections) {
        const secExpanded = expandedIds.has(sec.id);
        rows.push({
          kind: 'section',
          id: sec.id,
          key: `section:${sec.id}`,
          notebookId: nb.id,
          section: sec,
          expanded: secExpanded,
        });
        if (!secExpanded) {
          continue;
        }
        for (const page of sec.pages) {
          rows.push({
            kind: 'page',
            id: page.id,
            key: `page:${page.id}`,
            notebookId: nb.id,
            sectionId: sec.id,
            page,
          });
        }
      }
    }
    return rows;
  }, [notebooks, expandedIds]);

  const virtualizer = useVirtualizer({
    count: flatRows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 6,
    getItemKey: (index) => flatRows[index]?.key ?? index,
    initialRect: { width: DEFAULT_SIDEBAR_WIDTH, height: 560 },
    observeElementRect: (instance, cb) =>
      defaultObserveElementRect(instance, (rect) => {
        if (rect.width === 0 && rect.height === 0) {
          cb({ width: DEFAULT_SIDEBAR_WIDTH, height: 560 });
        } else {
          cb(rect);
        }
      }),
  });

  const activeNotebookName = useMemo(() => {
    if (activePage) {
      for (const nb of notebooks) {
        if (nb.sections.some((sec) => sec.id === activePage.sectionId)) {
          return nb.name;
        }
      }
    }
    return notebooks[0]?.name ?? 'Sumi';
  }, [activePage, notebooks]);

  const handleResizePointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (event.pointerType === 'pen') {
      return;
    }
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = width;

    const handleMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerType === 'pen') {
        return;
      }
      setWidth(clampSidebarWidth(startWidth + (moveEvent.clientX - startX)));
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const handleSubmitNotebook = async () => {
    const trimmed = newNotebookName.trim();
    if (trimmed.length === 0) {
      return;
    }
    await createNotebook(trimmed);
    setNewNotebookName('');
    setCreatingNotebook(false);
  };

  const handleSubmitSection = async () => {
    const trimmed = newSectionName.trim();
    if (!creatingSectionFor || trimmed.length === 0) {
      return;
    }
    await createSection(creatingSectionFor, trimmed);
    setNewSectionName('');
    setCreatingSectionFor(null);
  };

  const startRename = (kind: NodeKind, id: string, currentName: string) => {
    setRenamingTarget({ kind, id });
    setRenameDraft(currentName);
  };

  const commitRename = async () => {
    if (!renamingTarget) {
      return;
    }
    const trimmed = renameDraft.trim();
    const target = renamingTarget;
    setRenamingTarget(null);
    if (trimmed.length === 0) {
      return;
    }
    await renameNode(target.kind, target.id, trimmed);
    if (target.kind === 'page' && activePage?.id === target.id) {
      await openPage(target.id);
    }
  };

  const handleCreatePageInSection = async (sectionId: string) => {
    const pageId = await createPage(sectionId, 'Untitled');
    await openPage(pageId);
  };

  const handleTrashPage = async (pageId: string) => {
    const wasActive = activePage?.id === pageId;
    await trashPage(pageId);
    if (wasActive) {
      const remaining = useTreeStore.getState().getFlatPageOrder();
      await openPage(remaining[0]?.id ?? null);
    }
  };

  const handleDeleteSection = async (sectionId: string) => {
    const activeWasInSection = activePage?.sectionId === sectionId;
    await deleteSection(sectionId);
    if (activeWasInSection) {
      const remaining = useTreeStore.getState().getFlatPageOrder();
      await openPage(remaining[0]?.id ?? null);
    }
  };

  const handleDeleteNotebook = async (notebookId: string) => {
    const nb = notebooks.find((item) => item.id === notebookId);
    const activeWasInNotebook =
      activePage !== null &&
      (nb?.sections.some((sec) => sec.id === activePage.sectionId) ?? false);
    await deleteNotebook(notebookId);
    if (activeWasInNotebook) {
      const remaining = useTreeStore.getState().getFlatPageOrder();
      await openPage(remaining[0]?.id ?? null);
    }
  };

  const handleRestorePage = async (pageId: string) => {
    await restorePage(pageId);
    if (!activePage) {
      await openPage(pageId);
    }
  };

  const handleChooseDbFolder = async () => {
    if (isTauriRuntime()) {
      const selected = await openDialog({
        directory: true,
        multiple: false,
        title: 'Choose Sumi Database Folder',
      });
      if (typeof selected === 'string' && selected.length > 0) {
        await chooseDbFolder(selected);
      }
      return;
    }
    const currentDir = dbStatus?.dbPath
      ? dbStatus.dbPath.replace(/[\\/][^\\/]+$/, '')
      : 'C:\\LocalNotes';
    setDbFolderDraft(currentDir);
    setDbPopoverOpen((open) => !open);
  };

  const canDropOnRow = (drag: DragPayload | null, row: FlatRow): boolean => {
    if (!drag || drag.id === row.id) {
      return false;
    }
    if (drag.kind === 'notebook') {
      return row.kind === 'notebook';
    }
    if (drag.kind === 'section') {
      return row.kind === 'section' || row.kind === 'notebook';
    }
    return row.kind === 'page' || row.kind === 'section';
  };

  const handleRowDragStart = (
    event: ReactDragEvent<HTMLLIElement>,
    row: FlatRow,
  ) => {
    const parentId =
      row.kind === 'notebook'
        ? null
        : row.kind === 'section'
          ? row.notebookId
          : row.sectionId;
    const payload: DragPayload = { kind: row.kind, id: row.id, parentId };
    setDragPayload(payload);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', `${row.kind}:${row.id}`);
  };

  const handleRowDrop = async (
    event: ReactDragEvent<HTMLLIElement>,
    targetRow: FlatRow,
  ) => {
    event.preventDefault();
    setDragOverKey(null);
    if (!dragPayload || !canDropOnRow(dragPayload, targetRow)) {
      setDragPayload(null);
      return;
    }

    const drag = dragPayload;
    setDragPayload(null);

    if (drag.kind === 'notebook' && targetRow.kind === 'notebook') {
      const filtered = notebooks.filter((nb) => nb.id !== drag.id);
      const targetIndex = filtered.findIndex((nb) => nb.id === targetRow.id);
      const origDragIdx = notebooks.findIndex((nb) => nb.id === drag.id);
      const origTargetIdx = notebooks.findIndex((nb) => nb.id === targetRow.id);
      const insertIndex =
        origDragIdx !== -1 && origDragIdx < origTargetIdx
          ? targetIndex + 1
          : Math.max(0, targetIndex);
      await reorderNode('notebook', drag.id, null, insertIndex);
      return;
    }

    if (drag.kind === 'section') {
      if (targetRow.kind === 'notebook') {
        const nb = notebooks.find((item) => item.id === targetRow.id);
        const filteredLen =
          nb?.sections.filter((sec) => sec.id !== drag.id).length ?? 0;
        await reorderNode('section', drag.id, targetRow.id, filteredLen);
        return;
      }
      if (targetRow.kind === 'section') {
        const nb = notebooks.find((item) => item.id === targetRow.notebookId);
        const sections = nb?.sections ?? [];
        const filtered = sections.filter((sec) => sec.id !== drag.id);
        const targetIndex = filtered.findIndex(
          (sec) => sec.id === targetRow.id,
        );
        const origDragIdx = sections.findIndex((sec) => sec.id === drag.id);
        const origTargetIdx = sections.findIndex(
          (sec) => sec.id === targetRow.id,
        );
        const insertIndex =
          drag.parentId === targetRow.notebookId &&
          origDragIdx !== -1 &&
          origDragIdx < origTargetIdx
            ? targetIndex + 1
            : Math.max(0, targetIndex);
        await reorderNode(
          'section',
          drag.id,
          targetRow.notebookId,
          insertIndex,
        );
      }
      return;
    }

    if (drag.kind === 'page') {
      if (targetRow.kind === 'section') {
        const sec = notebooks
          .flatMap((nb) => nb.sections)
          .find((item) => item.id === targetRow.id);
        const filteredLen =
          sec?.pages.filter((page) => page.id !== drag.id).length ?? 0;
        await reorderNode('page', drag.id, targetRow.id, filteredLen);
        return;
      }
      if (targetRow.kind === 'page') {
        const sec = notebooks
          .flatMap((nb) => nb.sections)
          .find((item) => item.id === targetRow.sectionId);
        const pages = sec?.pages ?? [];
        const filtered = pages.filter((page) => page.id !== drag.id);
        const targetIndex = filtered.findIndex(
          (page) => page.id === targetRow.id,
        );
        const origDragIdx = pages.findIndex((page) => page.id === drag.id);
        const origTargetIdx = pages.findIndex(
          (page) => page.id === targetRow.id,
        );
        const insertIndex =
          drag.parentId === targetRow.sectionId &&
          origDragIdx !== -1 &&
          origDragIdx < origTargetIdx
            ? targetIndex + 1
            : Math.max(0, targetIndex);
        await reorderNode('page', drag.id, targetRow.sectionId, insertIndex);
      }
    }
  };

  return (
    <aside
      data-testid="sidebar"
      style={{ width: `${width}px` }}
      className="relative shrink-0 h-full border-r border-[var(--line)] bg-[var(--bg-app)] flex flex-col"
    >
      <div className="h-[36px] px-3 border-b border-[var(--line)] flex items-center justify-between gap-2 shrink-0">
        <span className="text-[13px] font-semibold tracking-tight text-[var(--text)] truncate">
          Sumi 墨
        </span>
        <button
          type="button"
          data-testid="new-notebook-btn"
          onClick={() => {
            setCreatingSectionFor(null);
            setCreatingNotebook((prev) => !prev);
          }}
          className="px-2 py-0.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--accent)]"
        >
          + Notebook
        </button>
      </div>

      {creatingNotebook && (
        <div className="px-2 py-1.5 border-b border-[var(--line)] bg-[var(--bg-raised)] flex items-center gap-1.5 shrink-0">
          <input
            type="text"
            data-testid="create-notebook-input"
            value={newNotebookName}
            onChange={(event) => setNewNotebookName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                void handleSubmitNotebook();
              } else if (event.key === 'Escape') {
                setCreatingNotebook(false);
                setNewNotebookName('');
              }
            }}
            placeholder="Notebook name"
            className="flex-1 min-w-0 px-2 py-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-code)] text-[12px] text-[var(--text)] placeholder:text-[var(--text-faint)]"
          />
          <button
            type="button"
            data-testid="create-notebook-submit"
            onClick={() => void handleSubmitNotebook()}
            className="px-2 py-1 rounded-[6px] border border-[var(--line)] text-[12px] text-[var(--accent)]"
          >
            Add
          </button>
        </div>
      )}

      {creatingSectionFor !== null && (
        <div className="px-2 py-1.5 border-b border-[var(--line)] bg-[var(--bg-raised)] flex items-center gap-1.5 shrink-0">
          <input
            type="text"
            data-testid="create-section-input"
            value={newSectionName}
            onChange={(event) => setNewSectionName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                void handleSubmitSection();
              } else if (event.key === 'Escape') {
                setCreatingSectionFor(null);
                setNewSectionName('');
              }
            }}
            placeholder="Section name"
            className="flex-1 min-w-0 px-2 py-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-code)] text-[12px] text-[var(--text)] placeholder:text-[var(--text-faint)]"
          />
          <button
            type="button"
            data-testid="create-section-submit"
            onClick={() => void handleSubmitSection()}
            className="px-2 py-1 rounded-[6px] border border-[var(--line)] text-[12px] text-[var(--accent)]"
          >
            Add
          </button>
        </div>
      )}

      <nav
        ref={scrollRef}
        data-testid="sidebar-tree-scroll"
        aria-label="Notebook tree"
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden py-1"
      >
        {flatRows.length === 0 ? (
          <div className="px-3 py-4 text-[12px] text-[var(--text-faint)]">
            No notebooks yet.
          </div>
        ) : (
          <ul
            data-testid="sidebar-virtual-container"
            className="m-0 p-0 list-none"
            style={{
              height: `${virtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const row = flatRows[virtualRow.index];
              if (!row) {
                return null;
              }

              const isPage = row.kind === 'page';
              const isActive = isPage && activePage?.id === row.id;
              const isRenaming =
                renamingTarget !== null &&
                renamingTarget.kind === row.kind &&
                renamingTarget.id === row.id;
              const isDragTarget = dragOverKey === row.key;
              const label =
                row.kind === 'notebook'
                  ? row.notebook.name
                  : row.kind === 'section'
                    ? row.section.name
                    : row.page.title || 'Untitled';
              const indentPx =
                row.kind === 'notebook' ? 8 : row.kind === 'section' ? 20 : 32;

              return (
                <li
                  key={row.key}
                  data-index={virtualRow.index}
                  data-testid={`tree-${row.kind}-${row.id}`}
                  draggable={!isRenaming}
                  onDragStart={(event) => handleRowDragStart(event, row)}
                  onDragOver={(event) => {
                    if (canDropOnRow(dragPayload, row)) {
                      event.preventDefault();
                      if (dragOverKey !== row.key) {
                        setDragOverKey(row.key);
                      }
                    }
                  }}
                  onDragLeave={() => {
                    if (dragOverKey === row.key) {
                      setDragOverKey(null);
                    }
                  }}
                  onDrop={(event) => void handleRowDrop(event, row)}
                  onDragEnd={() => {
                    setDragPayload(null);
                    setDragOverKey(null);
                  }}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${ROW_HEIGHT}px`,
                    transform: `translateY(${virtualRow.start}px)`,
                    paddingLeft: `${indentPx}px`,
                    backgroundColor: isActive
                      ? 'var(--bg-raised)'
                      : 'transparent',
                    borderTop: isDragTarget
                      ? '1px solid var(--accent)'
                      : undefined,
                  }}
                  className="group pr-2 flex items-center justify-between gap-1 text-[13px]"
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1 bottom-1 w-[2px] bg-[var(--accent)]"
                    />
                  )}

                  {isRenaming ? (
                    <input
                      type="text"
                      data-testid={`rename-input-${row.id}`}
                      value={renameDraft}
                      onChange={(event) => setRenameDraft(event.target.value)}
                      onBlur={() => void commitRename()}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          void commitRename();
                        } else if (event.key === 'Escape') {
                          setRenamingTarget(null);
                        }
                      }}
                      className="flex-1 min-w-0 h-[22px] px-1.5 rounded-[4px] border border-[var(--accent)] bg-[var(--bg-code)] text-[12px] text-[var(--text)]"
                    />
                  ) : (
                    <button
                      type="button"
                      data-testid={`tree-select-${row.kind}-${row.id}`}
                      onClick={() => {
                        if (row.kind === 'notebook' || row.kind === 'section') {
                          toggleExpand(row.id);
                        } else {
                          void openPage(row.id);
                        }
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'F2') {
                          event.preventDefault();
                          startRename(row.kind, row.id, label);
                        }
                      }}
                      style={{
                        color: isActive
                          ? 'var(--text)'
                          : row.kind === 'notebook'
                            ? 'var(--text)'
                            : 'var(--text-muted)',
                      }}
                      className="flex-1 min-w-0 h-full flex items-center gap-1.5 text-left truncate bg-transparent border-0 p-0 cursor-pointer"
                    >
                      {(row.kind === 'notebook' || row.kind === 'section') && (
                        <span className="text-[10px] text-[var(--text-faint)] w-3 shrink-0">
                          {row.expanded ? '▾' : '▸'}
                        </span>
                      )}
                      <span
                        className={
                          row.kind === 'notebook'
                            ? 'truncate font-medium'
                            : 'truncate'
                        }
                      >
                        {label}
                      </span>
                    </button>
                  )}

                  {!isRenaming && (
                    <div className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 flex items-center gap-0.5 shrink-0">
                      <span
                        aria-hidden="true"
                        title="Drag to reorder"
                        className="px-0.5 text-[11px] text-[var(--text-faint)] cursor-grab"
                      >
                        ⋮
                      </span>
                      {row.kind === 'notebook' && (
                        <>
                          <button
                            type="button"
                            aria-label={`Add section to ${label}`}
                            onClick={() => {
                              setCreatingNotebook(false);
                              setCreatingSectionFor(row.id);
                              setNewSectionName('');
                            }}
                            className="px-1 py-0.5 rounded-[4px] text-[11px] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--bg-raised)]"
                          >
                            +S
                          </button>
                          <button
                            type="button"
                            aria-label={`Rename ${label}`}
                            onClick={() =>
                              startRename('notebook', row.id, label)
                            }
                            className="px-1 py-0.5 rounded-[4px] text-[11px] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--bg-raised)]"
                          >
                            Ren
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${label}`}
                            onClick={() => void handleDeleteNotebook(row.id)}
                            className="px-1 py-0.5 rounded-[4px] text-[11px] text-[var(--text-muted)] hover:text-[var(--mode-erase)] hover:bg-[var(--bg-raised)]"
                          >
                            Del
                          </button>
                        </>
                      )}
                      {row.kind === 'section' && (
                        <>
                          <button
                            type="button"
                            aria-label={`New page in ${label}`}
                            onClick={() =>
                              void handleCreatePageInSection(row.id)
                            }
                            className="px-1 py-0.5 rounded-[4px] text-[11px] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--bg-raised)]"
                          >
                            +P
                          </button>
                          <button
                            type="button"
                            aria-label={`Rename ${label}`}
                            onClick={() =>
                              startRename('section', row.id, label)
                            }
                            className="px-1 py-0.5 rounded-[4px] text-[11px] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--bg-raised)]"
                          >
                            Ren
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${label}`}
                            onClick={() => void handleDeleteSection(row.id)}
                            className="px-1 py-0.5 rounded-[4px] text-[11px] text-[var(--text-muted)] hover:text-[var(--mode-erase)] hover:bg-[var(--bg-raised)]"
                          >
                            Del
                          </button>
                        </>
                      )}
                      {row.kind === 'page' && (
                        <>
                          <button
                            type="button"
                            aria-label={`Rename ${label}`}
                            onClick={() => startRename('page', row.id, label)}
                            className="px-1 py-0.5 rounded-[4px] text-[11px] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--bg-raised)]"
                          >
                            Ren
                          </button>
                          <button
                            type="button"
                            aria-label={`Trash ${label}`}
                            onClick={() => void handleTrashPage(row.id)}
                            className="px-1 py-0.5 rounded-[4px] text-[11px] text-[var(--text-muted)] hover:text-[var(--mode-erase)] hover:bg-[var(--bg-raised)]"
                          >
                            Del
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </nav>

      <div className="border-t border-[var(--line)] shrink-0">
        <button
          type="button"
          data-testid="trash-toggle-btn"
          onClick={() => setTrashOpen((open) => !open)}
          className="w-full h-[28px] px-3 flex items-center justify-between text-[12px] text-[var(--text-muted)] hover:text-[var(--text)] bg-transparent border-0"
        >
          <span>Trash ({trash.length})</span>
          <span className="text-[10px] text-[var(--text-faint)]">
            {trashOpen ? '▾' : '▸'}
          </span>
        </button>

        {trashOpen && (
          <div
            data-testid="trash-drawer"
            className="max-h-[156px] overflow-y-auto border-t border-[var(--line)] bg-[var(--bg-code)] px-2 py-1.5 flex flex-col gap-1"
          >
            {trash.length === 0 ? (
              <div className="px-1 py-1 text-[12px] text-[var(--text-faint)]">
                Trash is empty
              </div>
            ) : (
              <>
                <div className="flex justify-end px-1 pb-0.5">
                  <button
                    type="button"
                    data-testid="purge-all-trash-btn"
                    onClick={() => void purgeTrash()}
                    className="text-[11px] text-[var(--mode-erase)] hover:underline bg-transparent border-0 p-0"
                  >
                    Purge All
                  </button>
                </div>
                {trash.map((item) => (
                  <div
                    key={item.id}
                    data-testid={`trash-item-${item.id}`}
                    className="h-[26px] px-1.5 rounded-[4px] flex items-center justify-between gap-1 text-[12px] text-[var(--text-muted)]"
                  >
                    <span className="truncate flex-1 min-w-0">
                      {item.title || 'Untitled'}
                    </span>
                    <button
                      type="button"
                      aria-label={`Restore ${item.title}`}
                      onClick={() => void handleRestorePage(item.id)}
                      className="px-1.5 py-0.5 rounded-[4px] border border-[var(--line)] text-[11px] text-[var(--accent)]"
                    >
                      Restore
                    </button>
                    <button
                      type="button"
                      aria-label={`Purge ${item.title}`}
                      onClick={() => void purgeTrash(item.id)}
                      className="px-1.5 py-0.5 rounded-[4px] border border-[var(--line)] text-[11px] text-[var(--mode-erase)]"
                    >
                      Purge
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </div>

      {dbPopoverOpen && (
        <div
          data-testid="db-folder-popover"
          className="border-t border-[var(--line)] bg-[var(--bg-raised)] px-2 py-2 flex flex-col gap-1.5 text-[12px]"
        >
          <div className="text-[11px] text-[var(--text-muted)] truncate">
            {dbStatus?.dbPath ?? 'C:\\LocalNotes\\sumi.db'}
          </div>
          <div className="flex items-center gap-1">
            <input
              type="text"
              data-testid="db-folder-input"
              value={dbFolderDraft}
              onChange={(event) => setDbFolderDraft(event.target.value)}
              className="flex-1 min-w-0 px-1.5 py-0.5 rounded-[4px] border border-[var(--line)] bg-[var(--bg-code)] text-[11px] text-[var(--text)]"
            />
            <button
              type="button"
              data-testid="db-folder-apply"
              onClick={() => {
                if (dbFolderDraft.trim().length > 0) {
                  void chooseDbFolder(dbFolderDraft.trim()).then(() => {
                    setDbPopoverOpen(false);
                  });
                }
              }}
              className="px-1.5 py-0.5 rounded-[4px] border border-[var(--line)] text-[11px] text-[var(--accent)]"
            >
              Use
            </button>
          </div>
        </div>
      )}

      <div className="h-[24px] px-2 border-t border-[var(--line)] flex items-center justify-between gap-1.5 text-[11px] text-[var(--text-muted)] shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            data-testid="sidebar-active-notebook"
            className="truncate max-w-[80px] text-[var(--text)]"
          >
            {activeNotebookName}
          </span>
          <span className="text-[var(--text-faint)]">·</span>
          <span
            data-testid="sidebar-save-status"
            style={{
              color:
                saveStatus === 'error'
                  ? 'var(--mode-erase)'
                  : saveStatus === 'saving'
                    ? 'var(--mode-draw)'
                    : 'var(--text-muted)',
            }}
          >
            {getSaveStatusLabel(saveStatus)}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="db-folder-btn"
            title={dbStatus?.dbPath ?? 'Choose database folder'}
            onClick={() => void handleChooseDbFolder()}
            className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text)] bg-transparent border-0 p-0"
          >
            DB
          </button>
          <button
            type="button"
            data-testid="perf-hint-btn"
            title="Toggle performance overlay (Ctrl+Shift+F12)"
            onClick={togglePerfOverlay}
            style={{ fontFamily: 'var(--font-code)' }}
            className="text-[10px] text-[var(--text-faint)] hover:text-[var(--text)] bg-transparent border-0 p-0"
          >
            Perf
          </button>
          {import.meta.env.DEV && (
            <button
              type="button"
              data-testid="dev-p0-spike-toggle"
              onClick={toggleWorkspaceView}
              className="px-1 rounded-[4px] border border-[var(--line)] text-[10px] text-[var(--accent)] hover:bg-[var(--bg-raised)]"
            >
              P0 Spike
            </button>
          )}
        </div>
      </div>

      <hr
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        data-testid="sidebar-resize-handle"
        onPointerDown={handleResizePointerDown}
        className="m-0 border-0 absolute top-0 right-0 bottom-0 w-[4px] -mr-[2px] cursor-col-resize z-10"
      />
    </aside>
  );
}
