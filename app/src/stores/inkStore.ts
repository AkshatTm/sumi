import { create } from 'zustand';
import type { InkWordRecord, SketchRecord } from '../ipc/types';
import { clampSizeLevel, type InkColor, type SizeLevel } from './sizeStore';

export interface InkWordVariant {
  sizeLevel: SizeLevel;
  width: number;
  height: number;
  baseline: number;
  strokesBytes: number[];
  svgPath: string;
}

export interface InkWordCacheEntry {
  id: string;
  pageId: string;
  sizeLevel: SizeLevel;
  color: InkColor;
  width: number;
  height: number;
  baseline: number;
  strokesBytes: number[];
  rawStrokesBytes: number[];
  svgPath: string;
  recognizedText: string | null;
  variants?: Partial<Record<SizeLevel, InkWordVariant>> | undefined;
}

export interface InkState {
  pageId: string | null;
  words: Map<string, InkWordCacheEntry>;
  dirtyWordIds: Set<string>;
  savedWordIds: Set<string>;
  selectedWordIds: Set<string>;
  sketches: Map<string, SketchRecord>;
  wordVersions: Map<string, number>;
  loadPageInk: (
    pageId: string | null,
    words: InkWordCacheEntry[],
    sketches?: SketchRecord[],
  ) => void;
  upsertWord: (entry: InkWordCacheEntry, markDirty?: boolean) => void;
  upsertWords: (entries: InkWordCacheEntry[], markDirty?: boolean) => void;
  setSelectedWordIds: (ids: Set<string>) => void;
  markSaved: (
    savedIds: string[],
    deletedIds: string[],
    expectedVersions?: Map<string, number>,
  ) => void;
  getWord: (id: string) => InkWordCacheEntry | undefined;
  reset: () => void;
}

export function clampInkColor(value: number): InkColor {
  if (value <= 0) {
    return 0;
  }
  if (value === 1) {
    return 1;
  }
  if (value === 2) {
    return 2;
  }
  return 3;
}

export function toInkWordRecord(
  entry: InkWordCacheEntry,
  pageIdOverride?: string,
): InkWordRecord {
  return {
    id: entry.id,
    pageId: pageIdOverride ?? entry.pageId,
    sizeLevel: entry.sizeLevel,
    color: entry.color,
    width: entry.width,
    height: entry.height,
    baseline: entry.baseline,
    strokes: [...entry.strokesBytes],
    rawStrokes: [...entry.rawStrokesBytes],
    recognizedText: entry.recognizedText,
  };
}

function setsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) {
    return false;
  }
  for (const item of a) {
    if (!b.has(item)) {
      return false;
    }
  }
  return true;
}

export const useInkStore = create<InkState>((set, get) => ({
  pageId: null,
  words: new Map<string, InkWordCacheEntry>(),
  dirtyWordIds: new Set<string>(),
  savedWordIds: new Set<string>(),
  selectedWordIds: new Set<string>(),
  sketches: new Map<string, SketchRecord>(),
  wordVersions: new Map<string, number>(),

  loadPageInk: (pageId, words, sketches = []) => {
    const wordMap = new Map<string, InkWordCacheEntry>();
    const saved = new Set<string>();
    const versions = new Map<string, number>();

    for (const raw of words) {
      const level = clampSizeLevel(raw.sizeLevel);
      const color = clampInkColor(raw.color);
      const entry: InkWordCacheEntry = {
        ...raw,
        sizeLevel: level,
        color,
        variants: {
          ...raw.variants,
          [level]: {
            sizeLevel: level,
            width: raw.width,
            height: raw.height,
            baseline: raw.baseline,
            strokesBytes: [...raw.strokesBytes],
            svgPath: raw.svgPath,
          },
        },
      };
      wordMap.set(entry.id, entry);
      saved.add(entry.id);
      versions.set(entry.id, 1);
    }

    const sketchMap = new Map<string, SketchRecord>();
    for (const s of sketches) {
      sketchMap.set(s.id, s);
    }

    set({
      pageId,
      words: wordMap,
      dirtyWordIds: new Set<string>(),
      savedWordIds: saved,
      selectedWordIds: new Set<string>(),
      sketches: sketchMap,
      wordVersions: versions,
    });
  },

  upsertWord: (entry, markDirty = true) => {
    get().upsertWords([entry], markDirty);
  },

  upsertWords: (entries, markDirty = true) => {
    if (entries.length === 0) {
      return;
    }
    set((state) => {
      const nextWords = new Map(state.words);
      const nextDirty = new Set(state.dirtyWordIds);
      const nextVersions = new Map(state.wordVersions);

      for (const raw of entries) {
        const prev = nextWords.get(raw.id);
        const level = clampSizeLevel(raw.sizeLevel);
        const color = clampInkColor(raw.color);
        const mergedVariants: Partial<Record<SizeLevel, InkWordVariant>> = {
          ...prev?.variants,
          ...raw.variants,
          [level]: {
            sizeLevel: level,
            width: raw.width,
            height: raw.height,
            baseline: raw.baseline,
            strokesBytes: [...raw.strokesBytes],
            svgPath: raw.svgPath,
          },
        };
        const nextEntry: InkWordCacheEntry = {
          ...raw,
          pageId: raw.pageId.length > 0 ? raw.pageId : (state.pageId ?? ''),
          sizeLevel: level,
          color,
          variants: mergedVariants,
        };
        nextWords.set(nextEntry.id, nextEntry);
        nextVersions.set(
          nextEntry.id,
          (nextVersions.get(nextEntry.id) ?? 0) + 1,
        );
        if (markDirty) {
          nextDirty.add(nextEntry.id);
        }
      }

      return {
        words: nextWords,
        dirtyWordIds: nextDirty,
        wordVersions: nextVersions,
      };
    });
  },

  setSelectedWordIds: (ids) => {
    set((state) => {
      if (setsEqual(state.selectedWordIds, ids)) {
        return state;
      }
      return { selectedWordIds: new Set(ids) };
    });
  },

  markSaved: (savedIds, deletedIds, expectedVersions) => {
    set((state) => {
      const nextDirty = new Set(state.dirtyWordIds);
      const nextSaved = new Set(state.savedWordIds);

      for (const id of savedIds) {
        nextSaved.add(id);
        const expectedVer = expectedVersions?.get(id);
        const currentVer = state.wordVersions.get(id) ?? 0;
        if (expectedVer === undefined || expectedVer === currentVer) {
          nextDirty.delete(id);
        }
      }

      for (const id of deletedIds) {
        nextSaved.delete(id);
        const expectedVer = expectedVersions?.get(id);
        const currentVer = state.wordVersions.get(id) ?? 0;
        if (expectedVer === undefined || expectedVer === currentVer) {
          nextDirty.delete(id);
        }
      }

      return {
        dirtyWordIds: nextDirty,
        savedWordIds: nextSaved,
      };
    });
  },

  getWord: (id) => get().words.get(id),

  reset: () =>
    set({
      pageId: null,
      words: new Map<string, InkWordCacheEntry>(),
      dirtyWordIds: new Set<string>(),
      savedWordIds: new Set<string>(),
      selectedWordIds: new Set<string>(),
      sketches: new Map<string, SketchRecord>(),
      wordVersions: new Map<string, number>(),
    }),
}));
