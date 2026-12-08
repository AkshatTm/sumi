import { create } from 'zustand';
import { listPageMeta, setPageStarred, setPageZoom } from '../ipc/client';

export interface PageMetaState {
  starred: Record<string, boolean>;
  zoom: Record<string, number>;
  starredOnly: boolean;
  load: () => Promise<void>;
  toggleStar: (pageId: string) => Promise<void>;
  saveZoom: (pageId: string, zoom: number) => Promise<void>;
  toggleStarredOnly: () => void;
  reset: () => void;
}

const INITIAL_STATE = {
  starred: {} as Record<string, boolean>,
  zoom: {} as Record<string, number>,
  starredOnly: false,
};

export const usePageMetaStore = create<PageMetaState>((set, get) => ({
  ...INITIAL_STATE,

  load: async () => {
    const entries = await listPageMeta();
    const starred: Record<string, boolean> = {};
    const zoom: Record<string, number> = {};
    for (const entry of entries) {
      starred[entry.pageId] = entry.starred;
      if (entry.zoom !== null) {
        zoom[entry.pageId] = entry.zoom;
      }
    }
    set({ starred, zoom });
  },

  toggleStar: async (pageId) => {
    const next = !(get().starred[pageId] ?? false);
    set((state) => ({ starred: { ...state.starred, [pageId]: next } }));
    try {
      await setPageStarred(pageId, next);
    } catch (error) {
      set((state) => ({ starred: { ...state.starred, [pageId]: !next } }));
      throw error;
    }
  },

  saveZoom: async (pageId, zoom) => {
    set((state) => ({ zoom: { ...state.zoom, [pageId]: zoom } }));
    await setPageZoom(pageId, zoom);
  },

  toggleStarredOnly: () =>
    set((state) => ({ starredOnly: !state.starredOnly })),

  reset: () => set({ ...INITIAL_STATE }),
}));
