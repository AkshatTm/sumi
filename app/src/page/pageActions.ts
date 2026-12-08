import { create } from 'zustand';
import { useLayoutStore } from '../panes/layoutStore';
import { usePageMetaStore } from '../stores/pageMetaStore';
import { usePageStore } from '../stores/pageStore';
import { useTreeStore } from '../stores/treeStore';

export const PAGE_WIDTH_REFERENCE_PX = 794;
const VIEWPORT_PADDING_PX = 48;
const MAX_PAGE_WIDTH_ZOOM = 1;
const MIN_PAGE_WIDTH_ZOOM = 0.5;
const DEFAULT_PICKER_POSITION = { x: 280, y: 120 };

export interface MovePicker {
  pageId: string;
  x: number;
  y: number;
}

export interface PageActionsState {
  movePicker: MovePicker | null;
  openMovePicker: (pageId: string, x?: number, y?: number) => void;
  closeMovePicker: () => void;
}

export const usePageActionsStore = create<PageActionsState>((set) => ({
  movePicker: null,
  openMovePicker: (pageId, x, y) =>
    set({
      movePicker: {
        pageId,
        x: x ?? DEFAULT_PICKER_POSITION.x,
        y: y ?? DEFAULT_PICKER_POSITION.y,
      },
    }),
  closeMovePicker: () => set({ movePicker: null }),
}));

export async function duplicatePageAndOpen(pageId: string): Promise<void> {
  const copyId = await useTreeStore.getState().duplicatePage(pageId);
  await usePageStore.getState().openPage(copyId);
}

export async function movePageAndKeepOpen(
  pageId: string,
  sectionId: string,
): Promise<void> {
  await useTreeStore.getState().movePageToSection(pageId, sectionId);
  if (usePageStore.getState().activePage?.id === pageId) {
    await usePageStore.getState().openPage(pageId);
  }
}

export function toggleStarForActivePage(): Promise<void> {
  const pageId = usePageStore.getState().activePage?.id;
  return pageId === undefined
    ? Promise.resolve()
    : usePageMetaStore.getState().toggleStar(pageId);
}

export function pageWidthZoom(viewportWidth: number): number {
  const available = viewportWidth - VIEWPORT_PADDING_PX;
  const fitted = Math.round((available / PAGE_WIDTH_REFERENCE_PX) * 100) / 100;
  return Math.min(MAX_PAGE_WIDTH_ZOOM, Math.max(MIN_PAGE_WIDTH_ZOOM, fitted));
}

export function applyPageWidthZoom(): void {
  const viewport = document.querySelector<HTMLElement>(
    '[data-testid="register-scroll-viewport"]',
  );
  const zoom = viewport === null ? 1 : pageWidthZoom(viewport.clientWidth);
  usePageStore.getState().setZoom(zoom);
}

export function toggleStarredFilter(): void {
  usePageMetaStore.getState().toggleStarredOnly();
  if (usePageMetaStore.getState().starredOnly) {
    useLayoutStore.getState().setPageListOpen(true);
  }
}
