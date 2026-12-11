import { StatusDot } from '@astryxdesign/core';
import { useEffect, useRef, useState } from 'react';
import type { NodeKind } from '../ipc/types';
import { useModeStore } from '../stores/modeStore';
import { usePageStore } from '../stores/pageStore';
import { useScreensStore } from '../stores/screensStore';
import { useTreeStore } from '../stores/treeStore';
import {
  BookIcon,
  CheckIcon,
  ChevronDownIcon,
  PlusIcon,
  SettingsIcon,
  TrashIcon,
} from '../theme/icons';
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
  const switcherRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!switcherOpen) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        switcherRef.current?.contains(target) === true
      ) {
        return;
      }
      setSwitcherOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSwitcherOpen(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [switcherOpen]);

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

  const saveLabel =
    saveStatus === 'saving'
      ? 'Saving…'
      : saveStatus === 'error'
        ? 'Save error'
        : 'Saved';
  const saveVariant =
    saveStatus === 'error'
      ? 'error'
      : saveStatus === 'saving'
        ? 'warning'
        : 'success';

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
      <div
        ref={switcherRef}
        className="relative h-[40px] px-2 shrink-0 flex items-center gap-1 border-b border-[var(--line)]"
      >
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
            className="flex-1 min-w-0 h-[30px] px-2 flex items-center justify-between gap-2 rounded-[6px] bg-transparent border-0 text-[13px] font-semibold text-[var(--text)] hover:bg-[var(--bg-hover)] transition-[background-color,color,transform] duration-[140ms] ease-[var(--ease-atelier)] active:scale-[0.98] cursor-pointer"
          >
            <span className="flex items-center gap-2 min-w-0">
              <BookIcon size={14} className="shrink-0 text-[var(--accent)]" />
              <span data-testid="sidebar-active-notebook" className="truncate">
                {notebook?.name ?? 'No notebook'}
              </span>
            </span>
            <ChevronDownIcon
              size={13}
              className={`shrink-0 text-[var(--text-muted)] transition-transform duration-[140ms] ease-[var(--ease-atelier)] ${
                switcherOpen ? 'rotate-180' : ''
              }`}
            />
          </button>
        )}

        {switcherOpen && (
          <ul
            aria-label="Notebooks"
            data-testid="notebook-switcher-list"
            style={{ transformOrigin: 'top center' }}
            className="atelier-popover-surface absolute left-2 right-2 top-[40px] z-20 m-0 p-1 list-none rounded-[8px]"
          >
            {notebooks.map((nb) => {
              const active = nb.id === notebook?.id;
              return (
                <li key={nb.id}>
                  <button
                    type="button"
                    data-testid={`notebook-option-${nb.id}`}
                    onClick={() => void handleSelectNotebook(nb.id)}
                    className={`w-full h-[28px] px-2 flex items-center justify-between gap-2 text-left text-[13px] bg-transparent border-0 rounded-[6px] transition-[background-color,color] duration-[140ms] ease-[var(--ease-atelier)] hover:bg-[var(--bg-hover)] cursor-pointer ${
                      active
                        ? 'text-[var(--text)] font-medium'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    <span className="truncate">{nb.name}</span>
                    {active && (
                      <CheckIcon
                        size={13}
                        className="shrink-0 text-[var(--accent)]"
                      />
                    )}
                  </button>
                </li>
              );
            })}
            <li className="mt-1 pt-1 border-t border-[var(--line)]">
              <button
                type="button"
                data-testid="new-notebook-btn"
                onClick={() => {
                  setSwitcherOpen(false);
                  setCreating('notebook');
                  setCreateDraft('');
                }}
                className="w-full h-[28px] px-2 flex items-center gap-1.5 text-left text-[13px] text-[var(--text-muted)] bg-transparent border-0 rounded-[6px] transition-[background-color,color] duration-[140ms] ease-[var(--ease-atelier)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)] cursor-pointer"
              >
                <PlusIcon
                  size={13}
                  className="shrink-0 text-[var(--text-faint)]"
                />
                <span>New notebook</span>
              </button>
            </li>
          </ul>
        )}
      </div>

      {creating === 'notebook' && (
        <div className="px-2 py-1.5 shrink-0 flex">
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
        className="flex-1 min-h-0 overflow-y-auto py-1"
      >
        <ul className="m-0 p-0 list-none flex flex-col gap-0.5">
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
                className={`h-[32px] mx-1.5 px-2 flex items-center gap-2 rounded-[6px] transition-[background-color,color] duration-[140ms] ease-[var(--ease-atelier)] ${
                  selected
                    ? 'bg-[var(--bg-row-selected-pane1)] text-[var(--text)] font-medium'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]'
                }`}
              >
                <span
                  aria-hidden="true"
                  data-testid={`section-color-${sec.id}`}
                  style={{
                    backgroundColor: sectionColorFor(sectionColors, sec, index),
                  }}
                  className="w-[3px] h-[18px] shrink-0 rounded-full"
                />
                {isRenaming ? (
                  <div className="flex-1 min-w-0 flex items-center">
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
                    className={`flex-1 min-w-0 h-full text-left text-[13px] text-inherit truncate bg-transparent border-0 cursor-pointer ${
                      selected ? 'font-medium' : 'font-normal'
                    }`}
                  >
                    {sec.name}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="shrink-0 p-1.5 border-t border-[var(--line)]">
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
            className="w-full h-[30px] px-2 flex items-center gap-1.5 text-left text-[12px] text-[var(--text-muted)] bg-transparent border-0 rounded-[6px] hover:bg-[var(--bg-hover)] hover:text-[var(--text)] disabled:opacity-40 transition-[background-color,color,transform] duration-[140ms] ease-[var(--ease-atelier)] enabled:active:scale-[0.98] cursor-pointer"
          >
            <PlusIcon size={13} className="shrink-0 text-[var(--text-faint)]" />
            <span>New section</span>
          </button>
        )}
      </div>

      <div className="h-[34px] px-2.5 shrink-0 border-t border-[var(--line)] flex items-center justify-between gap-2 text-[12px] text-[var(--text-muted)]">
        <span
          data-testid="sidebar-save-status"
          className={`min-w-0 flex items-center gap-2 ${
            saveStatus === 'error'
              ? 'text-[var(--mode-erase)]'
              : 'text-[var(--text-muted)]'
          }`}
        >
          <StatusDot
            variant={saveVariant}
            label={saveLabel}
            isPulsing={saveStatus === 'saving'}
          />
          <span className="truncate">{saveLabel}</span>
        </span>
        <span className="shrink-0 flex items-center gap-0.5">
          {import.meta.env.DEV && (
            <>
              <button
                type="button"
                data-testid="perf-hint-btn"
                title="Toggle performance overlay (Ctrl+Shift+F12)"
                onClick={togglePerfOverlay}
                className="h-[24px] px-1.5 rounded-[5px] bg-transparent border-0 text-[11px] text-[var(--text-faint)] hover:text-[var(--text)] hover:bg-[var(--bg-hover)] transition-[background-color,color,transform] duration-[140ms] ease-[var(--ease-atelier)] active:scale-[0.97] cursor-pointer"
              >
                Perf
              </button>
              <button
                type="button"
                data-testid="dev-p0-spike-toggle"
                onClick={toggleWorkspaceView}
                className="h-[24px] px-1.5 rounded-[5px] bg-transparent border-0 text-[11px] text-[var(--text-faint)] hover:text-[var(--accent)] hover:bg-[var(--bg-hover)] transition-[background-color,color,transform] duration-[140ms] ease-[var(--ease-atelier)] active:scale-[0.97] cursor-pointer"
              >
                P0 Spike
              </button>
            </>
          )}
          <button
            type="button"
            data-testid="sidebar-trash-btn"
            aria-label="Open Trash"
            title="Trash"
            onClick={() => useScreensStore.getState().show('trash')}
            className="w-[26px] h-[26px] flex items-center justify-center rounded-[6px] bg-transparent border-0 text-[var(--text-faint)] hover:text-[var(--text)] hover:bg-[var(--bg-hover)] transition-[background-color,color,transform] duration-[140ms] ease-[var(--ease-atelier)] active:scale-[0.97] cursor-pointer"
          >
            <TrashIcon size={14} />
          </button>
          <button
            type="button"
            data-testid="sidebar-settings-btn"
            aria-label="Settings"
            title="Settings"
            onClick={() => useScreensStore.getState().show('settings')}
            className="w-[26px] h-[26px] flex items-center justify-center rounded-[6px] bg-transparent border-0 text-[var(--text-faint)] hover:text-[var(--text)] hover:bg-[var(--bg-hover)] transition-[background-color,color,transform] duration-[140ms] ease-[var(--ease-atelier)] active:scale-[0.97] cursor-pointer"
          >
            <SettingsIcon size={14} />
          </button>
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
