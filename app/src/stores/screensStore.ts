import { create } from 'zustand';

export type ScreenId =
  | 'settings'
  | 'trash'
  | 'export'
  | 'notebookSettings'
  | 'welcome';

export interface ScreensState {
  openScreen: ScreenId | null;
  show: (screen: ScreenId) => void;
  close: () => void;
}

export const useScreensStore = create<ScreensState>((set) => ({
  openScreen: null,
  show: (screen) => set({ openScreen: screen }),
  close: () => set({ openScreen: null }),
}));
