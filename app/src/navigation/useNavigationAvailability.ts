import { useTreeStore } from '../stores/treeStore';
import { hasLiveEntry, useHistoryStore } from './historyStore';
import { isPageLive } from './navigate';

export interface NavigationAvailability {
  canGoBack: boolean;
  canGoForward: boolean;
}

export function useNavigationAvailability(): NavigationAvailability {
  useTreeStore((state) => state.notebooks);
  const canGoBack = useHistoryStore((state) =>
    hasLiveEntry(state.back, isPageLive),
  );
  const canGoForward = useHistoryStore((state) =>
    hasLiveEntry(state.forward, isPageLive),
  );
  return { canGoBack, canGoForward };
}
