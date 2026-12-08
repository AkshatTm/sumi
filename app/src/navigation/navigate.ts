import { usePageStore } from '../stores/pageStore';
import { useTreeStore } from '../stores/treeStore';
import { type PageLiveness, useHistoryStore } from './historyStore';

export function isPageLive(pageId: string): boolean {
  return useTreeStore
    .getState()
    .getFlatPageOrder()
    .some((page) => page.id === pageId);
}

async function openTarget(target: string | null): Promise<void> {
  if (target !== null) {
    await usePageStore.getState().openPage(target);
  }
}

export async function navigateBack(): Promise<void> {
  const live: PageLiveness = isPageLive;
  await openTarget(useHistoryStore.getState().stepBack(live));
}

export async function navigateForward(): Promise<void> {
  const live: PageLiveness = isPageLive;
  await openTarget(useHistoryStore.getState().stepForward(live));
}
