import { create } from 'zustand';
import { getSettings, setSetting } from '../ipc/client';
import type { NotebookNode, PageSummary, SectionNode } from '../ipc/types';

export type RuleStyle = 'wide' | 'college' | 'grid' | 'none';
export type PageSort = 'manual' | 'created' | 'modified' | 'title';

export const SECTION_COLORS = [
  '#C2706A',
  '#D19A5B',
  '#CDBB63',
  '#7FBF8E',
  '#5FAFAF',
  '#6EA8FE',
  '#9C86D9',
  '#C27BA0',
] as const;

export const RULE_STYLES: readonly RuleStyle[] = [
  'wide',
  'college',
  'grid',
  'none',
];

const SECTION_COLOR_PREFIX = 'section-color:';
const PAGE_RULE_PREFIX = 'page-rule:';

function isRuleStyle(value: string): value is RuleStyle {
  return (RULE_STYLES as readonly string[]).includes(value);
}

export interface LayoutState {
  pageListOpen: boolean;
  pageSort: PageSort;
  selectedNotebookId: string | null;
  selectedSectionId: string | null;
  sectionColors: Record<string, string>;
  pageRules: Record<string, RuleStyle>;
  togglePageList: () => void;
  setPageListOpen: (open: boolean) => void;
  setPageSort: (sort: PageSort) => void;
  selectNotebook: (id: string | null) => void;
  selectSection: (notebookId: string | null, sectionId: string | null) => void;
  setSectionColor: (sectionId: string, color: string) => Promise<void>;
  setPageRule: (pageId: string, style: RuleStyle) => Promise<void>;
  loadLayoutSettings: () => Promise<void>;
  reset: () => void;
}

const INITIAL_STATE = {
  pageListOpen: true,
  pageSort: 'manual' as PageSort,
  selectedNotebookId: null,
  selectedSectionId: null,
  sectionColors: {},
  pageRules: {},
};

export const useLayoutStore = create<LayoutState>((set) => ({
  ...INITIAL_STATE,
  togglePageList: () => set((state) => ({ pageListOpen: !state.pageListOpen })),
  setPageListOpen: (pageListOpen) => set({ pageListOpen }),
  setPageSort: (pageSort) => set({ pageSort }),
  selectNotebook: (selectedNotebookId) =>
    set({ selectedNotebookId, selectedSectionId: null }),
  selectSection: (selectedNotebookId, selectedSectionId) =>
    set({ selectedNotebookId, selectedSectionId }),
  setSectionColor: async (sectionId, color) => {
    set((state) => ({
      sectionColors: { ...state.sectionColors, [sectionId]: color },
    }));
    await setSetting(`${SECTION_COLOR_PREFIX}${sectionId}`, color);
  },
  setPageRule: async (pageId, style) => {
    set((state) => ({ pageRules: { ...state.pageRules, [pageId]: style } }));
    await setSetting(`${PAGE_RULE_PREFIX}${pageId}`, style);
  },
  loadLayoutSettings: async () => {
    const settings = await getSettings();
    const sectionColors: Record<string, string> = {};
    const pageRules: Record<string, RuleStyle> = {};
    for (const [key, value] of Object.entries(settings)) {
      if (key.startsWith(SECTION_COLOR_PREFIX)) {
        sectionColors[key.slice(SECTION_COLOR_PREFIX.length)] = value;
      } else if (key.startsWith(PAGE_RULE_PREFIX) && isRuleStyle(value)) {
        pageRules[key.slice(PAGE_RULE_PREFIX.length)] = value;
      }
    }
    set({ sectionColors, pageRules });
  },
  reset: () => set({ ...INITIAL_STATE }),
}));

export interface ResolvedSelection {
  notebook: NotebookNode | null;
  section: SectionNode | null;
}

export function resolveSelection(
  notebooks: NotebookNode[],
  notebookId: string | null,
  sectionId: string | null,
): ResolvedSelection {
  const bySection =
    sectionId === null
      ? null
      : (notebooks.find((nb) =>
          nb.sections.some((sec) => sec.id === sectionId),
        ) ?? null);
  const notebook =
    bySection ??
    notebooks.find((nb) => nb.id === notebookId) ??
    notebooks[0] ??
    null;
  const section =
    notebook?.sections.find((sec) => sec.id === sectionId) ??
    notebook?.sections[0] ??
    null;
  return { notebook, section };
}

export function sectionColorFor(
  colors: Record<string, string>,
  section: SectionNode,
  index: number,
): string {
  return (
    colors[section.id] ??
    SECTION_COLORS[index % SECTION_COLORS.length] ??
    SECTION_COLORS[0]
  );
}

export function sortPages(pages: PageSummary[], sort: PageSort): PageSummary[] {
  const copy = [...pages];
  switch (sort) {
    case 'manual':
      return copy;
    case 'created':
      return copy.sort((a, b) => b.createdAt - a.createdAt);
    case 'modified':
      return copy.sort((a, b) => b.updatedAt - a.updatedAt);
    case 'title':
      return copy.sort((a, b) =>
        (a.title || 'Untitled').localeCompare(b.title || 'Untitled'),
      );
  }
}

export function ruleSpacingForStyle(
  style: RuleStyle,
  notebookSpacing: number,
): number {
  return style === 'college' || style === 'grid' ? 24 : notebookSpacing;
}
