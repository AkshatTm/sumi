import { create } from 'zustand';

export type SizeLevel = 0 | 1 | 2 | 3;
export type InkColor = 0 | 1 | 2 | 3;

export interface SizeState {
  level: SizeLevel;
  color: InkColor;
  setLevel: (level: SizeLevel) => void;
  stepLevelUp: () => void;
  stepLevelDown: () => void;
  setColor: (color: InkColor) => void;
  reset: () => void;
}

export function clampSizeLevel(value: number): SizeLevel {
  if (value <= 0) {
    return 0;
  }
  if (value >= 3) {
    return 3;
  }
  if (value === 2) {
    return 2;
  }
  return 1;
}

export const useSizeStore = create<SizeState>((set) => ({
  level: 1,
  color: 0,
  setLevel: (level) => set({ level }),
  stepLevelUp: () =>
    set((state) => ({ level: clampSizeLevel(state.level + 1) })),
  stepLevelDown: () =>
    set((state) => ({ level: clampSizeLevel(state.level - 1) })),
  setColor: (color) => set({ color }),
  reset: () => set({ level: 1, color: 0 }),
}));
