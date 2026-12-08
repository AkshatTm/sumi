import { generateKeyBetween } from 'fractional-indexing';
import { create } from 'zustand';
import {
  type CreateNotebookOptions,
  type CreatePageOptions,
  type CreateSectionOptions,
  createNotebook,
  createPage,
  createSection,
  deleteNotebook,
  deleteSection,
  duplicatePage,
  listTree,
  moveNode,
  purgeTrash,
  renameNode,
  restorePage,
  setNotebookRuleSpacing,
  trashPage,
} from '../ipc/client';
import type {
  NodeKind,
  NotebookNode,
  PageSummary,
  TrashedPageSummary,
  TreeResponse,
} from '../ipc/types';

export interface TreeState {
  notebooks: NotebookNode[];
  trash: TrashedPageSummary[];
  expandedIds: Set<string>;
  knownExpandableIds: Set<string>;
  loading: boolean;
  error: string | null;
  loadTree: () => Promise<TreeResponse>;
  toggleExpand: (id: string) => void;
  setExpanded: (id: string, expanded: boolean) => void;
  createNotebook: (
    name: string,
    options?: CreateNotebookOptions,
  ) => Promise<string>;
  createSection: (
    notebookId: string,
    name: string,
    options?: CreateSectionOptions,
  ) => Promise<string>;
  createPage: (
    sectionId: string,
    title: string,
    template?: string | null,
    options?: CreatePageOptions,
  ) => Promise<string>;
  renameNode: (kind: NodeKind, id: string, name: string) => Promise<void>;
  reorderNode: (
    kind: NodeKind,
    id: string,
    newParentId: string | null,
    targetIndex: number,
  ) => Promise<void>;
  deleteNotebook: (id: string) => Promise<void>;
  deleteSection: (id: string) => Promise<void>;
  duplicatePage: (id: string) => Promise<string>;
  movePageToSection: (id: string, sectionId: string) => Promise<void>;
  trashPage: (id: string) => Promise<void>;
  restorePage: (id: string) => Promise<void>;
  purgeTrash: (id?: string) => Promise<void>;
  setNotebookRuleSpacing: (id: string, ruleSpacing: number) => Promise<void>;
  updatePageTitleLocal: (pageId: string, title: string) => void;
  getFlatPageOrder: () => PageSummary[];
  findNotebookForSection: (sectionId: string) => NotebookNode | null;
  ensureDefaultSection: () => Promise<string>;
  reset: () => void;
}

function compareSortKeys(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function computeSiblingSortKey(
  siblings: ReadonlyArray<{ id: string; sortKey: string }>,
  movingId: string,
  targetIndex: number,
): string {
  const filtered = siblings
    .filter((item) => item.id !== movingId)
    .sort((a, b) => compareSortKeys(a.sortKey, b.sortKey));

  const clamped = Math.max(0, Math.min(targetIndex, filtered.length));
  const prevKey = clamped > 0 ? (filtered[clamped - 1]?.sortKey ?? null) : null;
  const nextKey =
    clamped < filtered.length ? (filtered[clamped]?.sortKey ?? null) : null;

  if (prevKey !== null && nextKey !== null && prevKey >= nextKey) {
    return generateKeyBetween(prevKey, null);
  }
  return generateKeyBetween(prevKey, nextKey);
}

export const useTreeStore = create<TreeState>((set, get) => ({
  notebooks: [],
  trash: [],
  expandedIds: new Set<string>(),
  knownExpandableIds: new Set<string>(),
  loading: false,
  error: null,

  loadTree: async () => {
    set({ loading: true, error: null });
    try {
      const tree = await listTree();
      set((state) => {
        const nextExpanded = new Set(state.expandedIds);
        const nextKnown = new Set(state.knownExpandableIds);
        for (const nb of tree.notebooks) {
          if (!nextKnown.has(nb.id)) {
            nextKnown.add(nb.id);
            nextExpanded.add(nb.id);
          }
          for (const sec of nb.sections) {
            if (!nextKnown.has(sec.id)) {
              nextKnown.add(sec.id);
              nextExpanded.add(sec.id);
            }
          }
        }
        return {
          notebooks: tree.notebooks,
          trash: tree.trash,
          expandedIds: nextExpanded,
          knownExpandableIds: nextKnown,
          loading: false,
          error: null,
        };
      });
      return tree;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to load tree';
      set({ loading: false, error: message });
      throw error;
    }
  },

  toggleExpand: (id) =>
    set((state) => {
      const next = new Set(state.expandedIds);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return { expandedIds: next };
    }),

  setExpanded: (id, expanded) =>
    set((state) => {
      const next = new Set(state.expandedIds);
      if (expanded) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return { expandedIds: next };
    }),

  createNotebook: async (name, options) => {
    const id = await createNotebook(name, options);
    get().setExpanded(id, true);
    await get().loadTree();
    return id;
  },

  createSection: async (notebookId, name, options) => {
    const id = await createSection(notebookId, name, options);
    set((state) => {
      const next = new Set(state.expandedIds);
      next.add(notebookId);
      next.add(id);
      return { expandedIds: next };
    });
    await get().loadTree();
    return id;
  },

  createPage: async (sectionId, title, template, options) => {
    const id = await createPage(sectionId, title, template, options);
    const parentNb = get().findNotebookForSection(sectionId);
    set((state) => {
      const next = new Set(state.expandedIds);
      if (parentNb) {
        next.add(parentNb.id);
      }
      next.add(sectionId);
      return { expandedIds: next };
    });
    await get().loadTree();
    return id;
  },

  renameNode: async (kind, id, name) => {
    await renameNode(kind, id, name);
    await get().loadTree();
  },

  reorderNode: async (kind, id, newParentId, targetIndex) => {
    const { notebooks } = get();
    let sortKey = 'a0';

    if (kind === 'notebook') {
      sortKey = computeSiblingSortKey(notebooks, id, targetIndex);
    } else if (kind === 'section') {
      const parentId =
        newParentId ??
        notebooks.find((nb) => nb.sections.some((sec) => sec.id === id))?.id ??
        null;
      const targetNb = notebooks.find((nb) => nb.id === parentId);
      sortKey = computeSiblingSortKey(
        targetNb?.sections ?? [],
        id,
        targetIndex,
      );
      await moveNode(kind, id, parentId, sortKey);
      await get().loadTree();
      return;
    } else {
      let fallbackSectionId: string | null = null;
      for (const nb of notebooks) {
        const found = nb.sections.find((sec) =>
          sec.pages.some((page) => page.id === id),
        );
        if (found) {
          fallbackSectionId = found.id;
          break;
        }
      }
      const targetSectionId = newParentId ?? fallbackSectionId;
      let targetPages: PageSummary[] = [];
      for (const nb of notebooks) {
        const found = nb.sections.find((sec) => sec.id === targetSectionId);
        if (found) {
          targetPages = found.pages;
          break;
        }
      }
      sortKey = computeSiblingSortKey(targetPages, id, targetIndex);
      await moveNode(kind, id, targetSectionId, sortKey);
      await get().loadTree();
      return;
    }

    await moveNode(kind, id, newParentId, sortKey);
    await get().loadTree();
  },

  deleteNotebook: async (id) => {
    await deleteNotebook(id);
    await get().loadTree();
  },

  deleteSection: async (id) => {
    await deleteSection(id);
    await get().loadTree();
  },

  duplicatePage: async (id) => {
    const newId = await duplicatePage(id);
    await get().loadTree();
    return newId;
  },

  movePageToSection: async (id, sectionId) => {
    await get().reorderNode('page', id, sectionId, Number.MAX_SAFE_INTEGER);
  },

  trashPage: async (id) => {
    await trashPage(id);
    await get().loadTree();
  },

  restorePage: async (id) => {
    await restorePage(id);
    await get().loadTree();
  },

  purgeTrash: async (id) => {
    await purgeTrash(id);
    await get().loadTree();
  },

  setNotebookRuleSpacing: async (id, ruleSpacing) => {
    await setNotebookRuleSpacing(id, ruleSpacing);
    set((state) => ({
      notebooks: state.notebooks.map((nb) =>
        nb.id === id ? { ...nb, ruleSpacing } : nb,
      ),
    }));
    await get().loadTree();
  },

  updatePageTitleLocal: (pageId, title) =>
    set((state) => ({
      notebooks: state.notebooks.map((nb) => ({
        ...nb,
        sections: nb.sections.map((sec) => ({
          ...sec,
          pages: sec.pages.map((page) =>
            page.id === pageId ? { ...page, title } : page,
          ),
        })),
      })),
    })),

  getFlatPageOrder: () => {
    const result: PageSummary[] = [];
    for (const nb of get().notebooks) {
      for (const sec of nb.sections) {
        for (const page of sec.pages) {
          result.push(page);
        }
      }
    }
    return result;
  },

  findNotebookForSection: (sectionId) => {
    for (const nb of get().notebooks) {
      if (nb.sections.some((sec) => sec.id === sectionId)) {
        return nb;
      }
    }
    return null;
  },

  ensureDefaultSection: async () => {
    let { notebooks } = get();
    if (notebooks.length === 0) {
      await get().loadTree();
      notebooks = get().notebooks;
    }
    for (const nb of notebooks) {
      const firstSection = nb.sections[0];
      if (firstSection) {
        return firstSection.id;
      }
    }
    const targetNb = notebooks[0];
    if (targetNb) {
      return get().createSection(targetNb.id, 'General');
    }
    const nbId = await get().createNotebook('Notes');
    return get().createSection(nbId, 'General');
  },

  reset: () =>
    set({
      notebooks: [],
      trash: [],
      expandedIds: new Set<string>(),
      knownExpandableIds: new Set<string>(),
      loading: false,
      error: null,
    }),
}));
