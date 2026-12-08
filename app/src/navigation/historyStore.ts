import { create } from 'zustand';

export const RECENT_PAGE_LIMIT = 10;

export type PageLiveness = (pageId: string) => boolean;

export interface HistoryState {
  back: string[];
  forward: string[];
  current: string | null;
  recent: string[];
  visit: (pageId: string | null) => void;
  stepBack: (isLive: PageLiveness) => string | null;
  stepForward: (isLive: PageLiveness) => string | null;
  reset: () => void;
}

const INITIAL_STATE = {
  back: [] as string[],
  forward: [] as string[],
  current: null as string | null,
  recent: [] as string[],
};

function pushUnique(stack: string[], pageId: string): string[] {
  return stack[stack.length - 1] === pageId ? stack : [...stack, pageId];
}

function takeLiveTarget(
  stack: string[],
  current: string | null,
  isLive: PageLiveness,
): { target: string | null; rest: string[] } {
  const rest = [...stack];
  while (rest.length > 0) {
    const candidate = rest.pop();
    if (candidate !== undefined && candidate !== current && isLive(candidate)) {
      return { target: candidate, rest };
    }
  }
  return { target: null, rest };
}

export function hasLiveEntry(stack: string[], isLive: PageLiveness): boolean {
  return stack.some((pageId) => isLive(pageId));
}

export const useHistoryStore = create<HistoryState>((set, get) => ({
  ...INITIAL_STATE,

  visit: (pageId) => {
    if (pageId === null) {
      return;
    }
    const { current, back, recent } = get();
    const nextRecent = [pageId, ...recent.filter((id) => id !== pageId)].slice(
      0,
      RECENT_PAGE_LIMIT,
    );
    if (pageId === current) {
      set({ recent: nextRecent });
      return;
    }
    set({
      back: current === null ? back : pushUnique(back, current),
      forward: [],
      current: pageId,
      recent: nextRecent,
    });
  },

  stepBack: (isLive) => {
    const { back, forward, current } = get();
    const { target, rest } = takeLiveTarget(back, current, isLive);
    if (target === null) {
      set({ back: rest });
      return null;
    }
    set({
      back: rest,
      forward: current === null ? forward : pushUnique(forward, current),
      current: target,
    });
    return target;
  },

  stepForward: (isLive) => {
    const { back, forward, current } = get();
    const { target, rest } = takeLiveTarget(forward, current, isLive);
    if (target === null) {
      set({ forward: rest });
      return null;
    }
    set({
      forward: rest,
      back: current === null ? back : pushUnique(back, current),
      current: target,
    });
    return target;
  },

  reset: () => set({ ...INITIAL_STATE }),
}));
