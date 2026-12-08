import { create } from 'zustand';

export const SAVED_VISIBLE_MS = 1500;

export interface SavedState {
  visible: boolean;
  flash: () => void;
  hide: () => void;
}

let hideTimer: ReturnType<typeof setTimeout> | null = null;

function clearHideTimer(): void {
  if (hideTimer !== null) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
}

export const useSavedStore = create<SavedState>((set) => ({
  visible: false,
  flash: () => {
    clearHideTimer();
    set({ visible: true });
    hideTimer = setTimeout(() => {
      hideTimer = null;
      set({ visible: false });
    }, SAVED_VISIBLE_MS);
  },
  hide: () => {
    clearHideTimer();
    set({ visible: false });
  },
}));
