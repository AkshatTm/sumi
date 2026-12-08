import { useState } from 'react';
import type { NodeKind } from '../ipc/types';
import { useModeStore } from '../stores/modeStore';
import { usePageStore } from '../stores/pageStore';
import { useTreeStore } from '../stores/treeStore';
import { ContextMenu, MenuItem } from './ContextMenu';
import {
  resolveSelection,
  SECTION_COLORS,
  sectionColorFor,
  sortPages,
  useLayoutStore,
} from './layoutStore';
import { ResizablePane } from './ResizablePane';

interface NotebookPaneProps {
  open: boolean;
}

type MenuTarget =
  | { kind: 'section'; id: string; x: number; y: number }
  | { kind: 'notebook'; id: string; x: number; y: number };

interface RenameTarget {
  kind: NodeKind;
  id: string;
}

const NAME_INPUT_CLASS =
  'flex-1 min-w-0 h-[24px] px-2 rounded-[4px] border border-[var(--accent)] bg-[var(--bg-code)] text-[13px] text-[var(--text)]';

export function NotebookPane({ open }: NotebookPaneProps) {
  const notebooks = useTreeStore((state) => state.notebooks);
  const createNotebook = useTreeStore((state) => state.createNotebook);
  const createSection = useTreeStore((state) => state.createSection);
  const renameNode = useTreeStore((state) => state.renameNode);
  const deleteNotebook = useTreeStore((state) => state.deleteNotebook);
  const deleteSection = useTreeStore((state) => state.deleteSection);
  const openPage = usePageStore((state) => state.openPage);
  const saveStatus = usePageStore((state) => state.saveStatus);
  const toggleWorkspaceView = useModeStore(
    (state) => state.toggleWorkspaceView,
  );
  const togglePerfOverlay = useModeStore((state) => state.togglePerfOverlay);
  const activePageSectionId = usePageStore(
    (state) => state.activePage?.sectionId ?? null,
  );

  const selectedNotebookId = useLayoutStore(
    (state) => state.selectedNotebookId,
  );
  const selectedSectionId = useLayoutStore((state) => state.selectedSectionId);
  const sectionColors = useLayoutStore((state) => state.sectionColors);
  const pageSort = useLayoutStore((state) => state.pageSort);
  const selectNotebook = useLayoutStore((state) => state.selectNotebook);
  const selectSection = useLayoutStore((state) => state.selectSection);
  const setSectionColor = useLayoutStore((state) => state.setSectionColor);

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [creating, setCreating] = useState<'notebook' | 'section' | null>(null);
  const [createDraft, setCreateDraft] = useState('');
  const [renaming, setRenaming] = useState<RenameTarget | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [menu, setMenu] = useState<MenuTarget | null>(null);

  const { notebook, section } = resolveSelection(
    notebooks,
    selectedNotebookId,
    selectedSectionId,
  );

  const openFirstPageOf = async (pages: { id: string }[]) => {
    await openPage(pages[0]?.id ?? null);
  };

  const handleSelectNotebook = async (notebookId: string) => {
    setSwitcherOpen(false);
    selectNotebook(notebookId);
    const target = notebooks.find((nb) => nb.id === notebookId);
    const firstSection = target?.sections[0];
    if (firstSection) {
      selectSection(notebookId, firstSection.id);
      await openFirstPageOf(sortPages(firstSection.pages, pageSort));
    } else {
      await openPage(null);
    }
  };

  const handleSelectSection = async (notebookId: string, sectionId: string) => {
    selectSection(notebookId, sectionId);
    const target = notebooks
      .find((nb) => nb.id === notebookId)
      ?.sections.find((sec) => sec.id === sectionId);
    if (target && activePageSectionId !== sectionId) {
      await openFirstPageOf(sortPages(target.pages, pageSort));
    }
  };

  const handleSubmitCreate = async () => {
    const name = createDraft.trim();
    const kind = creating;
    setCreating(null);
    setCreateDraft('');
    if (name.length === 0 || kind === null) {
      return;
    }
    if (kind === 'notebook') {
      const id = await createNotebook(name);
      await handleSelectNotebook(id);
      return;
    }
    if (notebook) {
      const id = await createSection(notebook.id, name);
      selectSection(notebook.id, id);
      await openPage(null);
    }
  };

  const startRename = (target: RenameTarget, currentName: string) => {
    setMenu(null);
    setSwitcherOpen(false);
    setRenaming(target);
    setRenameDraft(currentName);
  };

  const commitRename = async () => {
    const target = renaming;
    const name = renameDraft.trim();
    setRenaming(null);
    if (target && name.length > 0) {
      await renameNode(target.kind, target.id, name);
    }
  };

  const reopenFirstRemainingPage = async () => {
    const remaining = useTreeStore.getState().getFlatPageOrder();
    await openPage(remaining[0]?.id ?? null);
  };

  const handleDeleteSection = async (sectionId: string) => {
    setMenu(null);
    const activeWasInSection = activePageSectionId === sectionId;
    await deleteSection(sectionId);
    if (activeWasInSection) {
      await reopenFirstRemainingPage();
    }
  };

  const handleDeleteNotebook = async (notebookId: string) => {
    setMenu(null);
    const target = notebooks.find((nb) => nb.id === notebookId);
    const activeWasInNotebook =
      target?.sections.some((sec) => sec.id === activePageSectionId) ?? false;
    await deleteNotebook(notebookId);
    selectNotebook(null);
    if (activeWasInNotebook) {
      await reopenFirstRemainingPage();
    }
  };

  const renderNameInput = (
    testId: string,
    value: string,
    onChange: (value: string) => void,
    onSubmit: () => void,
    onCancel: () => void,
    placeholder?: string,
  ) => (
    <input
      type="text"
      data-testid={testId}
      value={value}
      placeholder={placeholder}
      ref={(node) => node?.focus()}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onCancel}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          onSubmit();
        } else if (event.key === 'Escape') {
          onCancel();
        }
      }}
      className={NAME_INPUT_CLASS}
    />
  );

  const menuSection =
    menu?.kind === 'section'
      ? (notebook?.sections.find((sec) => sec.id === menu.id) ?? null)
      : null;
  const menuNotebook =
    menu?.kind === 'notebook'
      ? (notebooks.find((nb) => nb.id === menu.id) ?? null)
      : null;

  return (
    <ResizablePane
      testId="sidebar"
      handleTestId="sidebar-resize-handle"
      label="Notebooks"
      open={open}
      defaultWidth={240}
      minWidth={180}
      maxWidth={360}
      background="var(--bg-pane1)"
    >
      <div className="relative h-[40px] px-2 shrink-0 flex items-center gap-1">
        {renaming?.kind === 'notebook' && notebook ? (
          renderNameInput(
            `rename-input-${renaming.id}`,
            renameDraft,
            setRenameDraft,
            () => void commitRename(),
            () => setRenaming(null),
          )
        ) : (
          <button
            type="button"
            data-testid="notebook-switcher"
            aria-haspopup="listbox"
            aria-expanded={switcherOpen}
            onClick={() => setSwitcherOpen((value) => !value)}
            onContextMenu={(event) => {
              if (notebook) {
                event.preventDefault();
                setMenu({
                  kind: 'notebook',
                  id: notebook.id,
                  x: event.clientX,
                  y: event.clientY,
                });
              }
            }}
            className="flex-1 min-w-0 h-[32px] px-2 flex items-center justify-between gap-2 rounded-[4px] bg-transparent border-0 text-[14px] font-semibold text-[var(--text)] hover:bg-[var(--bg-hover)]"
          >
            <span className="flex items-center gap-2 min-w-0">
              <span
                aria-hidden="true"
                className="w-[14px] h-[16px] shrink-0 rounded-[2px] bg-[var(--accent)]"
              />
              <span data-testid="sidebar-active-notebook" className="truncate">
                {notebook?.name ?? 'No notebook'}
              </span>
            </span>
            <span
              aria-hidden="true"
              className="text-[10px] text-[var(--text-muted)]"
            >
              ▾
            </span>
          </button>
        )}

        {switcherOpen && (
          <ul
            aria-label="Notebooks"
            data-testid="notebook-switcher-list"
            className="absolute left-2 right-2 top-[38px] z-20 m-0 p-1 list-none rounded-[6px] border border-[var(--line)] bg-[var(--bg-raised)]"
          >
            {notebooks.map((nb) => (
              <li key={nb.id}>
                <button
                  type="button"
                  data-testid={`notebook-option-${nb.id}`}
                  onClick={() => void handleSelectNotebook(nb.id)}
                  className="w-full h-[28px] px-2 flex items-center text-left text-[13px] text-[var(--text)] bg-transparent border-0 rounded-[4px] hover:bg-[var(--bg-hover)]"
                >
                  <span className="truncate">{nb.name}</span>
                </button>
              </li>
            ))}
            <li>
              <button
                type="button"
                data-testid="new-notebook-btn"
                onClick={() => {
                  setSwitcherOpen(false);
                  setCreating('notebook');
                  setCreateDraft('');
                }}
                className="w-full h-[28px] px-2 flex items-center text-left text-[13px] text-[var(--text-muted)] bg-transparent border-0 rounded-[4px] hover:bg-[var(--bg-hover)]"
              >
                + New Notebook
              </button>
            </li>
          </ul>
        )}
      </div>

      {creating === 'notebook' && (
        <div className="px-2 pb-2 shrink-0 flex">
          {renderNameInput(
            'create-notebook-input',
            createDraft,
            setCreateDraft,
            () => void handleSubmitCreate(),
            () => setCreating(null),
            'Notebook name',
          )}
        </div>
      )}

      <nav
        aria-label="Sections"
        data-testid="section-list"
        className="flex-1 min-h-0 overflow-y-auto"
      >
        <ul className="m-0 p-0 list-none">
          {notebook?.sections.map((sec, index) => {
            const selected = sec.id === section?.id;
            const isRenaming =
              renaming?.kind === 'section' && renaming.id === sec.id;
            return (
              <li
                key={sec.id}
                data-testid={`section-row-${sec.id}`}
                data-selected={selected ? 'true' : 'false'}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setMenu({
                    kind: 'section',
                    id: sec.id,
                    x: event.clientX,
                    y: event.clientY,
                  });
                }}
                style={{
                  backgroundColor: selected ? '#2a2a2a' : undefined,
                }}
                className="h-[32px] flex items-stretch hover:bg-[var(--bg-hover)]"
              >
                <span className="w-[12px] shrink-0 flex items-center justify-center">
                  <span
                    aria-hidden="true"
                    data-testid={`section-color-${sec.id}`}
                    style={{
                      backgroundColor: sectionColorFor(
                        sectionColors,
                        sec,
                        index,
                      ),
                    }}
                    className="w-[4px] h-[18px] rounded-[2px]"
                  />
                </span>
                {isRenaming ? (
                  <div className="flex-1 min-w-0 px-2 flex items-center">
                    {renderNameInput(
                      `rename-input-${sec.id}`,
                      renameDraft,
                      setRenameDraft,
                      () => void commitRename(),
                      () => setRenaming(null),
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    data-testid={`section-select-${sec.id}`}
                    onClick={() =>
                      void handleSelectSection(sec.notebookId, sec.id)
                    }
                    onKeyDown={(event) => {
                      if (event.key === 'F2') {
                        event.preventDefault();
                        startRename({ kind: 'section', id: sec.id }, sec.name);
                      }
                    }}
                    style={{
                      color: selected ? 'var(--text)' : 'var(--text-muted)',
                      fontWeight: selected ? 700 : 400,
                    }}
                    className="flex-1 min-w-0 px-2 text-left text-[13px] truncate bg-transparent border-0 cursor-pointer"
                  >
                    {sec.name}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="shrink-0 p-2 border-t border-[var(--line)]">
        {creating === 'section' ? (
          renderNameInput(
            'create-section-input',
            createDraft,
            setCreateDraft,
            () => void handleSubmitCreate(),
            () => setCreating(null),
            'Section name',
          )
        ) : (
          <button
            type="button"
            data-testid="new-section-btn"
            disabled={notebook === null}
            onClick={() => {
              setCreating('section');
              setCreateDraft('');
            }}
            className="w-full h-[28px] px-2 text-left text-[13px] text-[var(--text-muted)] bg-transparent border-0 rounded-[4px] hover:bg-[var(--bg-hover)] hover:text-[var(--text)] disabled:opacity-50"
          >
            + New Section
          </button>
        )}
      </div>

      <div className="h-[24px] px-3 shrink-0 border-t border-[var(--line)] flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
        <span
          data-testid="sidebar-save-status"
          style={{
            color: saveStatus === 'error' ? 'var(--mode-erase)' : undefined,
          }}
        >
          {saveStatus === 'saving'
            ? 'Saving…'
            : saveStatus === 'error'
              ? 'Error'
              : 'Saved'}
        </span>
        <span className="flex items-center gap-2">
          <button
            type="button"
            data-testid="perf-hint-btn"
            title="Toggle performance overlay (Ctrl+Shift+F12)"
            onClick={togglePerfOverlay}
            className="bg-transparent border-0 p-0 text-[10px] text-[var(--text-faint)] hover:text-[var(--text)]"
          >
            Perf
          </button>
          {import.meta.env.DEV && (
            <button
              type="button"
              data-testid="dev-p0-spike-toggle"
              onClick={toggleWorkspaceView}
              className="px-1 rounded-[4px] border border-[var(--line)] text-[10px] text-[var(--accent)] hover:bg-[var(--bg-hover)]"
            >
              P0 Spike
            </button>
          )}
        </span>
      </div>

      {menu && (
        <ContextMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
          {menuSection && (
            <>
              <MenuItem
                label="Rename"
                onSelect={() =>
                  startRename(
                    { kind: 'section', id: menuSection.id },
                    menuSection.name,
                  )
                }
              />
              <div className="px-2 py-1.5 flex flex-wrap gap-1.5">
                {SECTION_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Colour ${color}`}
                    data-testid={`section-color-option-${color.slice(1)}`}
                    onClick={() => {
                      void setSectionColor(menuSection.id, color);
                      setMenu(null);
                    }}
                    style={{ backgroundColor: color }}
                    className="w-[16px] h-[16px] rounded-[4px] border-0 p-0"
                  />
                ))}
              </div>
              <MenuItem
                label="Delete"
                danger
                onSelect={() => void handleDeleteSection(menuSection.id)}
              />
            </>
          )}
          {menuNotebook && (
            <>
              <MenuItem
                label="Rename"
                onSelect={() =>
                  startRename(
                    { kind: 'notebook', id: menuNotebook.id },
                    menuNotebook.name,
                  )
                }
              />
              <MenuItem
                label="Delete"
                danger
                onSelect={() => void handleDeleteNotebook(menuNotebook.id)}
              />
            </>
          )}
        </ContextMenu>
      )}
    </ResizablePane>
  );
}
