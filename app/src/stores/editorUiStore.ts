import type { Editor } from '@tiptap/react';
import { create } from 'zustand';

export interface EditorUiState {
  activeEditor: Editor | null;
  paletteOpen: boolean;
  templatePickerOpen: boolean;
  cheatSheetOpen: boolean;
  chordState: string | null;
  setActiveEditor: (editor: Editor | null) => void;
  setPaletteOpen: (open: boolean) => void;
  togglePalette: () => void;
  setTemplatePickerOpen: (open: boolean) => void;
  setCheatSheetOpen: (open: boolean) => void;
  setChordState: (chord: string | null) => void;
  reset: () => void;
}

export const useEditorUiStore = create<EditorUiState>((set) => ({
  activeEditor: null,
  paletteOpen: false,
  templatePickerOpen: false,
  cheatSheetOpen: false,
  chordState: null,
  setActiveEditor: (activeEditor) => set({ activeEditor }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  togglePalette: () => set((state) => ({ paletteOpen: !state.paletteOpen })),
  setTemplatePickerOpen: (templatePickerOpen) => set({ templatePickerOpen }),
  setCheatSheetOpen: (cheatSheetOpen) => set({ cheatSheetOpen }),
  setChordState: (chordState) => set({ chordState }),
  reset: () =>
    set({
      activeEditor: null,
      paletteOpen: false,
      templatePickerOpen: false,
      cheatSheetOpen: false,
      chordState: null,
    }),
}));
