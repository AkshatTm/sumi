import { create } from 'zustand';
import type { InkWordRecord, SketchRecord } from '../ipc/types';
import { encodeSketchStrokes, type SketchStrokeData } from '../strip/inkEngine';
import { clampSizeLevel, type InkColor, type SizeLevel } from './sizeStore';

export const EMPTY_SKETCH_STROKES: SketchStrokeData[] = [];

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

export interface SketchCacheEntry {
  id: string;
  pageId: string;
  anchorBlock: 'self' | string;
  heightLines: number;
  rev: number;
  strokes: SketchStrokeData[];
}

export interface LassoedSketchSelection {
  sketchId: string;
  anchorBlock: string;
  strokeIds: string[];
}

export interface InkState {
  pageId: string | null;
  words: Map<string, InkWordCacheEntry>;
  dirtyWordIds: Set<string>;
  savedWordIds: Set<string>;
  selectedWordIds: Set<string>;
  sketches: Map<string, SketchRecord>;
  sketchEntries: Map<string, SketchCacheEntry>;
  sketchRevisions: Map<string, Map<number, SketchStrokeData[]>>;
  dirtySketchIds: Set<string>;
  savedSketchIds: Set<string>;
  sketchVersions: Map<string, number>;
  anchorBlockToSketchId: Map<string, string>;
  lassoedSketchSelection: LassoedSketchSelection | null;
  copiedSketchStrokes: SketchStrokeData[];
  wordVersions: Map<string, number>;
  loadPageInk: (
    pageId: string | null,
    words: InkWordCacheEntry[],
    sketches?: SketchRecord[],
    decodedSketches?: SketchCacheEntry[],
  ) => void;
  upsertWord: (entry: InkWordCacheEntry, markDirty?: boolean) => void;
  upsertWords: (entries: InkWordCacheEntry[], markDirty?: boolean) => void;
  setSelectedWordIds: (ids: Set<string>) => void;
  markSaved: (
    savedIds: string[],
    deletedIds: string[],
    expectedVersions?: Map<string, number>,
  ) => void;
  markSketchesSaved: (
    savedIds: string[],
    deletedIds: string[],
    expectedVersions?: Map<string, number>,
  ) => void;
  commitSketchRevision: (
    sketchId: string,
    anchorBlock: 'self' | string,
    heightLines: number,
    nextStrokes: SketchStrokeData[],
  ) => number;
  getSketchStrokesForRev: (sketchId: string, rev: number) => SketchStrokeData[];
  resolveSketchIdForBlock: (blockId: string) => string;
  syncSketchesFromDoc: (docJson: string) => void;
  setLassoedSketchSelection: (selection: LassoedSketchSelection | null) => void;
  setCopiedSketchStrokes: (strokes: SketchStrokeData[]) => void;
  getWord: (id: string) => InkWordCacheEntry | undefined;
  applyRecognizedTexts: (records: readonly InkWordRecord[]) => void;
  reset: () => void;
}

export function getAnchoredSketchId(blockId: string): string {
  return `anchor:${blockId}`;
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

export function toSketchRecord(
  entry: SketchCacheEntry,
  pageIdOverride?: string,
): SketchRecord {
  return {
    id: entry.id,
    pageId: pageIdOverride ?? entry.pageId,
    anchorBlock: entry.anchorBlock,
    heightLines: entry.heightLines,
    strokes: encodeSketchStrokes(entry.strokes),
  };
}

function cloneSketchStrokes(
  strokes: readonly SketchStrokeData[],
): SketchStrokeData[] {
  return strokes.map((s) => ({
    ...s,
    points: [...s.points],
  }));
}

interface DocSketchAttrs {
  sketchNodes: Map<string, { rev: number; heightLines: number }>;
  blockRevs: Map<string, number>;
}

interface RawDocNode {
  type?: string;
  attrs?: {
    id?: string;
    rev?: number;
    heightLines?: number;
    sketchRev?: number;
  };
  content?: RawDocNode[];
}

function scanDocSketchAttrs(docJson: string): DocSketchAttrs {
  const sketchNodes = new Map<string, { rev: number; heightLines: number }>();
  const blockRevs = new Map<string, number>();

  const walk = (node: RawDocNode) => {
    const id = typeof node.attrs?.id === 'string' ? node.attrs.id : '';
    if (id.length > 0) {
      if (node.type === 'sketch') {
        const rev =
          typeof node.attrs?.rev === 'number' && Number.isFinite(node.attrs.rev)
            ? node.attrs.rev
            : 0;
        const heightLines =
          typeof node.attrs?.heightLines === 'number' &&
          Number.isFinite(node.attrs.heightLines) &&
          node.attrs.heightLines > 0
            ? Math.round(node.attrs.heightLines)
            : 4;
        sketchNodes.set(id, { rev, heightLines });
      } else {
        const sketchRev =
          typeof node.attrs?.sketchRev === 'number' &&
          Number.isFinite(node.attrs.sketchRev)
            ? node.attrs.sketchRev
            : 0;
        blockRevs.set(id, sketchRev);
      }
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        walk(child);
      }
    }
  };

  try {
    const parsed = JSON.parse(docJson) as RawDocNode;
    walk(parsed);
  } catch {
    return { sketchNodes, blockRevs };
  }
  return { sketchNodes, blockRevs };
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
  sketchEntries: new Map<string, SketchCacheEntry>(),
  sketchRevisions: new Map<string, Map<number, SketchStrokeData[]>>(),
  dirtySketchIds: new Set<string>(),
  savedSketchIds: new Set<string>(),
  sketchVersions: new Map<string, number>(),
  anchorBlockToSketchId: new Map<string, string>(),
  lassoedSketchSelection: null,
  copiedSketchStrokes: [],
  wordVersions: new Map<string, number>(),

  loadPageInk: (pageId, words, sketches = [], decodedSketches) => {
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

    const sketchEntries = new Map<string, SketchCacheEntry>();
    const sketchRevisions = new Map<string, Map<number, SketchStrokeData[]>>();
    const savedSketchIds = new Set<string>();
    const sketchVersions = new Map<string, number>();
    const anchorBlockToSketchId = new Map<string, string>();

    const entriesToLoad: SketchCacheEntry[] =
      decodedSketches ??
      sketches.map((s) => ({
        id: s.id,
        pageId: s.pageId,
        anchorBlock: s.anchorBlock,
        heightLines: s.heightLines,
        rev: 1,
        strokes: [],
      }));

    for (const entry of entriesToLoad) {
      const clonedStrokes = cloneSketchStrokes(entry.strokes);
      const normalizedEntry: SketchCacheEntry = {
        ...entry,
        strokes: clonedStrokes,
      };
      sketchEntries.set(entry.id, normalizedEntry);
      const revMap = new Map<number, SketchStrokeData[]>();
      revMap.set(entry.rev, clonedStrokes);
      sketchRevisions.set(entry.id, revMap);
      savedSketchIds.add(entry.id);
      sketchVersions.set(entry.id, 1);
      if (entry.anchorBlock !== 'self') {
        anchorBlockToSketchId.set(entry.anchorBlock, entry.id);
      }
    }

    set({
      pageId,
      words: wordMap,
      dirtyWordIds: new Set<string>(),
      savedWordIds: saved,
      selectedWordIds: new Set<string>(),
      sketches: sketchMap,
      sketchEntries,
      sketchRevisions,
      dirtySketchIds: new Set<string>(),
      savedSketchIds,
      sketchVersions,
      anchorBlockToSketchId,
      lassoedSketchSelection: null,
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

  markSketchesSaved: (savedIds, deletedIds, expectedVersions) => {
    set((state) => {
      const nextDirty = new Set(state.dirtySketchIds);
      const nextSaved = new Set(state.savedSketchIds);

      for (const id of savedIds) {
        nextSaved.add(id);
        const expectedVer = expectedVersions?.get(id);
        const currentVer = state.sketchVersions.get(id) ?? 0;
        if (expectedVer === undefined || expectedVer === currentVer) {
          nextDirty.delete(id);
        }
      }

      for (const id of deletedIds) {
        nextSaved.delete(id);
        const expectedVer = expectedVersions?.get(id);
        const currentVer = state.sketchVersions.get(id) ?? 0;
        if (expectedVer === undefined || expectedVer === currentVer) {
          nextDirty.delete(id);
        }
      }

      return {
        dirtySketchIds: nextDirty,
        savedSketchIds: nextSaved,
      };
    });
  },

  commitSketchRevision: (sketchId, anchorBlock, heightLines, nextStrokes) => {
    const state = get();
    const existingEntry = state.sketchEntries.get(sketchId);
    const existingRevMap = state.sketchRevisions.get(sketchId);
    let maxRev = existingEntry ? existingEntry.rev : 0;
    if (existingRevMap) {
      for (const r of existingRevMap.keys()) {
        if (r > maxRev) {
          maxRev = r;
        }
      }
    }
    const nextRev = Math.max(1, maxRev + 1);
    const clonedStrokes = cloneSketchStrokes(nextStrokes);
    const safeHeightLines = Math.max(1, Math.round(heightLines));
    const pageId = existingEntry?.pageId ?? state.pageId ?? '';
    const nextEntry: SketchCacheEntry = {
      id: sketchId,
      pageId,
      anchorBlock,
      heightLines: safeHeightLines,
      rev: nextRev,
      strokes: clonedStrokes,
    };

    const nextEntries = new Map(state.sketchEntries);
    nextEntries.set(sketchId, nextEntry);

    const nextRevisions = new Map(state.sketchRevisions);
    const nextRevMap = new Map(existingRevMap ?? []);
    nextRevMap.set(nextRev, clonedStrokes);
    nextRevisions.set(sketchId, nextRevMap);

    const nextDirty = new Set(state.dirtySketchIds);
    nextDirty.add(sketchId);

    const nextVersions = new Map(state.sketchVersions);
    nextVersions.set(sketchId, (nextVersions.get(sketchId) ?? 0) + 1);

    const nextSketches = new Map(state.sketches);
    nextSketches.set(sketchId, toSketchRecord(nextEntry, pageId));

    const nextAnchorMap = new Map(state.anchorBlockToSketchId);
    if (anchorBlock !== 'self') {
      nextAnchorMap.set(anchorBlock, sketchId);
    }

    set({
      sketchEntries: nextEntries,
      sketchRevisions: nextRevisions,
      dirtySketchIds: nextDirty,
      sketchVersions: nextVersions,
      sketches: nextSketches,
      anchorBlockToSketchId: nextAnchorMap,
    });

    return nextRev;
  },

  getSketchStrokesForRev: (sketchId, rev) => {
    const state = get();
    const revMap = state.sketchRevisions.get(sketchId);
    const exact = revMap?.get(rev);
    if (exact) {
      return exact;
    }
    if (rev <= 0) {
      return EMPTY_SKETCH_STROKES;
    }
    return state.sketchEntries.get(sketchId)?.strokes ?? EMPTY_SKETCH_STROKES;
  },

  resolveSketchIdForBlock: (blockId) => {
    return (
      get().anchorBlockToSketchId.get(blockId) ?? getAnchoredSketchId(blockId)
    );
  },

  syncSketchesFromDoc: (docJson) => {
    const state = get();
    if (state.sketchEntries.size === 0) {
      return;
    }
    const { sketchNodes, blockRevs } = scanDocSketchAttrs(docJson);
    let changed = false;
    let nextEntries: Map<string, SketchCacheEntry> | null = null;
    let nextDirty: Set<string> | null = null;
    let nextVersions: Map<string, number> | null = null;
    let nextSketches: Map<string, SketchRecord> | null = null;

    for (const [sketchId, entry] of state.sketchEntries) {
      let targetRev: number | undefined;
      let targetHeightLines = entry.heightLines;

      if (entry.anchorBlock === 'self') {
        const nodeInfo = sketchNodes.get(sketchId);
        if (nodeInfo) {
          targetRev = nodeInfo.rev;
          targetHeightLines = nodeInfo.heightLines;
        }
      } else {
        targetRev = blockRevs.get(entry.anchorBlock);
      }

      if (targetRev === undefined) {
        continue;
      }

      if (entry.rev !== targetRev || entry.heightLines !== targetHeightLines) {
        const revMap = state.sketchRevisions.get(sketchId);
        const restoredStrokes =
          revMap?.get(targetRev) ??
          (targetRev <= 0 ? EMPTY_SKETCH_STROKES : entry.strokes);
        const updatedEntry: SketchCacheEntry = {
          ...entry,
          rev: targetRev,
          heightLines: targetHeightLines,
          strokes: restoredStrokes,
        };
        if (!nextEntries) {
          nextEntries = new Map(state.sketchEntries);
          nextDirty = new Set(state.dirtySketchIds);
          nextVersions = new Map(state.sketchVersions);
          nextSketches = new Map(state.sketches);
        }
        nextEntries.set(sketchId, updatedEntry);
        nextDirty?.add(sketchId);
        nextVersions?.set(sketchId, (nextVersions.get(sketchId) ?? 0) + 1);
        nextSketches?.set(sketchId, toSketchRecord(updatedEntry));
        changed = true;
      }
    }

    if (changed && nextEntries && nextDirty && nextVersions && nextSketches) {
      set({
        sketchEntries: nextEntries,
        dirtySketchIds: nextDirty,
        sketchVersions: nextVersions,
        sketches: nextSketches,
      });
    }
  },

  setLassoedSketchSelection: (lassoedSketchSelection) =>
    set({ lassoedSketchSelection }),

  setCopiedSketchStrokes: (strokes) =>
    set({ copiedSketchStrokes: cloneSketchStrokes(strokes) }),

  getWord: (id) => get().words.get(id),

  applyRecognizedTexts: (records) => {
    if (records.length === 0) {
      return;
    }
    set((state) => {
      let nextWords: Map<string, InkWordCacheEntry> | null = null;
      for (const record of records) {
        const existing = state.words.get(record.id);
        if (!existing || existing.recognizedText === record.recognizedText) {
          continue;
        }
        if (!nextWords) {
          nextWords = new Map(state.words);
        }
        nextWords.set(record.id, {
          ...existing,
          recognizedText: record.recognizedText,
        });
      }
      return nextWords ? { words: nextWords } : state;
    });
  },

  reset: () =>
    set({
      pageId: null,
      words: new Map<string, InkWordCacheEntry>(),
      dirtyWordIds: new Set<string>(),
      savedWordIds: new Set<string>(),
      selectedWordIds: new Set<string>(),
      sketches: new Map<string, SketchRecord>(),
      sketchEntries: new Map<string, SketchCacheEntry>(),
      sketchRevisions: new Map<string, Map<number, SketchStrokeData[]>>(),
      dirtySketchIds: new Set<string>(),
      savedSketchIds: new Set<string>(),
      sketchVersions: new Map<string, number>(),
      anchorBlockToSketchId: new Map<string, string>(),
      lassoedSketchSelection: null,
      copiedSketchStrokes: [],
      wordVersions: new Map<string, number>(),
    }),
}));
