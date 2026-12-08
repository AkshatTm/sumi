import type { Editor } from '@tiptap/react';
import { create } from 'zustand';

export interface EditorUiState {
  activeEditor: Editor | null;
  paletteOpen: boolean;
  templatePickerOpen: boolean;
  quickSwitcherOpen: boolean;
  searchModalOpen: boolean;
  findBarOpen: boolean;
  findFocusTick: number;
  tocModalOpen: boolean;
  pageLinkModalOpen: boolean;
  historyModalOpen: boolean;
  highlightedBlockId: string | null;
  cheatSheetOpen: boolean;
  chordState: string | null;
  setActiveEditor: (editor: Editor | null) => void;
  setPaletteOpen: (open: boolean) => void;
  togglePalette: () => void;
  setTemplatePickerOpen: (open: boolean) => void;
  setQuickSwitcherOpen: (open: boolean) => void;
  toggleQuickSwitcher: () => void;
  setSearchModalOpen: (open: boolean) => void;
  toggleSearchModal: () => void;
  openFindBar: () => void;
  closeFindBar: () => void;
  setTocModalOpen: (open: boolean) => void;
  toggleTocModal: () => void;
  setPageLinkModalOpen: (open: boolean) => void;
  togglePageLinkModal: () => void;
  setHistoryModalOpen: (open: boolean) => void;
  toggleHistoryModal: () => void;
  setHighlightedBlockId: (blockId: string | null) => void;
  closeAllModals: () => void;
  setCheatSheetOpen: (open: boolean) => void;
  setChordState: (chord: string | null) => void;
  reset: () => void;
}

const CLOSED_MODALS = {
  paletteOpen: false,
  templatePickerOpen: false,
  quickSwitcherOpen: false,
  searchModalOpen: false,
  tocModalOpen: false,
  pageLinkModalOpen: false,
  historyModalOpen: false,
} as const;

export const useEditorUiStore = create<EditorUiState>((set) => ({
  activeEditor: null,
  ...CLOSED_MODALS,
  findBarOpen: false,
  findFocusTick: 0,
  highlightedBlockId: null,
  cheatSheetOpen: false,
  chordState: null,
  setActiveEditor: (activeEditor) =>
    set((state) =>
      activeEditor ? { activeEditor } : { ...state, activeEditor },
    ),
  setPaletteOpen: (paletteOpen) =>
    set(
      paletteOpen
        ? { ...CLOSED_MODALS, paletteOpen: true }
        : { paletteOpen: false },
    ),
  togglePalette: () =>
    set((state) =>
      state.paletteOpen
        ? { paletteOpen: false }
        : { ...CLOSED_MODALS, paletteOpen: true },
    ),
  setTemplatePickerOpen: (templatePickerOpen) =>
    set(
      templatePickerOpen
        ? { ...CLOSED_MODALS, templatePickerOpen: true }
        : { templatePickerOpen: false },
    ),
  setQuickSwitcherOpen: (quickSwitcherOpen) =>
    set(
      quickSwitcherOpen
        ? { ...CLOSED_MODALS, quickSwitcherOpen: true }
        : { quickSwitcherOpen: false },
    ),
  toggleQuickSwitcher: () =>
    set((state) =>
      state.quickSwitcherOpen
        ? { quickSwitcherOpen: false }
        : { ...CLOSED_MODALS, quickSwitcherOpen: true },
    ),
  setSearchModalOpen: (searchModalOpen) =>
    set(
      searchModalOpen
        ? { ...CLOSED_MODALS, searchModalOpen: true }
        : { searchModalOpen: false },
    ),
  toggleSearchModal: () =>
    set((state) =>
      state.searchModalOpen
        ? { searchModalOpen: false }
        : { ...CLOSED_MODALS, searchModalOpen: true },
    ),
  openFindBar: () =>
    set((state) => ({
      ...CLOSED_MODALS,
      findBarOpen: true,
      findFocusTick: state.findFocusTick + 1,
    })),
  closeFindBar: () => set({ findBarOpen: false }),
  setTocModalOpen: (tocModalOpen) =>
    set(
      tocModalOpen
        ? { ...CLOSED_MODALS, tocModalOpen: true }
        : { tocModalOpen: false },
    ),
  toggleTocModal: () =>
    set((state) =>
      state.tocModalOpen
        ? { tocModalOpen: false }
        : { ...CLOSED_MODALS, tocModalOpen: true },
    ),
  setPageLinkModalOpen: (pageLinkModalOpen) =>
    set(
      pageLinkModalOpen
        ? { ...CLOSED_MODALS, pageLinkModalOpen: true }
        : { pageLinkModalOpen: false },
    ),
  togglePageLinkModal: () =>
    set((state) =>
      state.pageLinkModalOpen
        ? { pageLinkModalOpen: false }
        : { ...CLOSED_MODALS, pageLinkModalOpen: true },
    ),
  setHistoryModalOpen: (historyModalOpen) =>
    set(
      historyModalOpen
        ? { ...CLOSED_MODALS, historyModalOpen: true }
        : { historyModalOpen: false },
    ),
  toggleHistoryModal: () =>
    set((state) =>
      state.historyModalOpen
        ? { historyModalOpen: false }
        : { ...CLOSED_MODALS, historyModalOpen: true },
    ),
  setHighlightedBlockId: (highlightedBlockId) => set({ highlightedBlockId }),
  closeAllModals: () => set({ ...CLOSED_MODALS }),
  setCheatSheetOpen: (cheatSheetOpen) => set({ cheatSheetOpen }),
  setChordState: (chordState) => set({ chordState }),
  reset: () =>
    set({
      activeEditor: null,
      ...CLOSED_MODALS,
      findBarOpen: false,
      findFocusTick: 0,
      highlightedBlockId: null,
      cheatSheetOpen: false,
      chordState: null,
    }),
}));
