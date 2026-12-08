import { ulid } from 'ulid';
import { create } from 'zustand';
import {
  checkpoint,
  chooseDbFolder,
  deleteTemplate,
  getDbStatus,
  getPage,
  listTemplates,
  restoreLatestBackup,
  restoreVersion,
  savePage,
  upsertTemplate,
} from '../ipc/client';
import type {
  DbStatus,
  HeadingRecord,
  InkWordRecord,
  PageData,
  SketchRecord,
  TemplateRecord,
} from '../ipc/types';
import { useHistoryStore } from '../navigation/historyStore';
import { useSavedStore } from '../page/savedStore';
import {
  decodeSketchStrokes,
  outlineFromEncoded,
  recordOpenBatchTiming,
} from '../strip/inkEngine';
import {
  clampInkColor,
  type InkWordCacheEntry,
  type SketchCacheEntry,
  toInkWordRecord,
  toSketchRecord,
  useInkStore,
} from './inkStore';
import { usePageMetaStore } from './pageMetaStore';
import { SaveQueue, type SaveStatus } from './saveQueue';
import { useSettingsStore } from './settingsStore';
import { clampSizeLevel } from './sizeStore';
import { useTreeStore } from './treeStore';

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.0;
const ZOOM_STEP = 0.1;
const ZOOM_PERSIST_DELAY_MS = 400;

interface JsonNode {
  type?: string;
  text?: string;
  attrs?: {
    id?: string;
    level?: number;
    rev?: number;
    heightLines?: number;
    sketchRev?: number;
  };
  content?: JsonNode[];
}

function clampZoom(value: number): number {
  const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value));
  return Math.round(clamped * 100) / 100;
}

function collectNodeText(node: JsonNode): string {
  if (node.type === 'text') {
    return typeof node.text === 'string' ? node.text : '';
  }
  if (!Array.isArray(node.content)) {
    return '';
  }
  let out = '';
  for (const child of node.content) {
    out += collectNodeText(child);
  }
  return out;
}

export function extractBodyText(docJson: string): string {
  try {
    const parsed = JSON.parse(docJson) as JsonNode;
    if (!Array.isArray(parsed.content) || parsed.content.length === 0) {
      return '';
    }
    return parsed.content.map(collectNodeText).join('\n');
  } catch {
    return '';
  }
}

export function buildDocJsonFromText(
  text: string,
  existingDocJson?: string,
): string {
  let existingBlocks: JsonNode[] = [];
  if (existingDocJson) {
    try {
      const parsed = JSON.parse(existingDocJson) as JsonNode;
      if (Array.isArray(parsed.content)) {
        existingBlocks = parsed.content;
      }
    } catch {
      existingBlocks = [];
    }
  }

  const lines = text.split('\n');
  const content = lines.map((line, index) => {
    const prev = existingBlocks[index];
    const id =
      prev?.attrs?.id && prev.attrs.id.length > 0 ? prev.attrs.id : ulid();
    const level = typeof prev?.attrs?.level === 'number' ? prev.attrs.level : 1;
    return {
      type: 'paragraph',
      attrs: { id, level },
      content: line.length > 0 ? [{ type: 'text', text: line }] : [],
    };
  });

  return JSON.stringify({
    type: 'doc',
    content,
  });
}

function collectHeadingsFromJsonNode(
  node: JsonNode,
  headings: HeadingRecord[],
): void {
  if (node.type === 'paragraph') {
    const rawLevel = node.attrs?.level;
    const tocLevel = rawLevel === 3 ? 1 : rawLevel === 2 ? 2 : null;
    if (tocLevel !== null) {
      const blockId = node.attrs?.id ?? `block-${headings.length}`;
      const text = collectNodeText(node);
      headings.push({
        blockId,
        level: tocLevel,
        text: text.length > 0 ? text : null,
        position: headings.length,
      });
    }
  }
  if (Array.isArray(node.content)) {
    for (const child of node.content) {
      collectHeadingsFromJsonNode(child, headings);
    }
  }
}

function extractHeadings(docJson: string): HeadingRecord[] {
  try {
    const parsed = JSON.parse(docJson) as JsonNode;
    const headings: HeadingRecord[] = [];
    collectHeadingsFromJsonNode(parsed, headings);
    return headings;
  } catch {
    return [];
  }
}

function collectInkIdsFromNode(node: JsonNode, ids: Set<string>): void {
  if (node.type === 'inkWord' && typeof node.attrs?.id === 'string') {
    if (node.attrs.id.length > 0) {
      ids.add(node.attrs.id);
    }
  }
  if (Array.isArray(node.content)) {
    for (const child of node.content) {
      collectInkIdsFromNode(child, ids);
    }
  }
}

function collectReferencedInkWordIds(docJson: string): Set<string> {
  const ids = new Set<string>();
  try {
    const parsed = JSON.parse(docJson) as JsonNode;
    collectInkIdsFromNode(parsed, ids);
  } catch {
    return ids;
  }
  return ids;
}

function collectDocSketchReferences(docJson: string): {
  sketchNodeIds: Set<string>;
  blockIds: Set<string>;
  sketchRevs: Map<string, number>;
  blockSketchRevs: Map<string, number>;
} {
  const sketchNodeIds = new Set<string>();
  const blockIds = new Set<string>();
  const sketchRevs = new Map<string, number>();
  const blockSketchRevs = new Map<string, number>();

  const walk = (node: JsonNode) => {
    const id = typeof node.attrs?.id === 'string' ? node.attrs.id : '';
    if (id.length > 0) {
      if (node.type === 'sketch') {
        sketchNodeIds.add(id);
        const rev =
          typeof node.attrs?.rev === 'number' && Number.isFinite(node.attrs.rev)
            ? node.attrs.rev
            : 0;
        sketchRevs.set(id, rev);
      } else {
        blockIds.add(id);
        const sketchRev =
          typeof node.attrs?.sketchRev === 'number' &&
          Number.isFinite(node.attrs.sketchRev)
            ? node.attrs.sketchRev
            : 0;
        blockSketchRevs.set(id, sketchRev);
      }
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        walk(child);
      }
    }
  };

  try {
    const parsed = JSON.parse(docJson) as JsonNode;
    walk(parsed);
  } catch {
    return { sketchNodeIds, blockIds, sketchRevs, blockSketchRevs };
  }
  return { sketchNodeIds, blockIds, sketchRevs, blockSketchRevs };
}

function collectSketchSyncDelta(
  docJson: string,
  pageId: string,
): { sketchUpserts: SketchRecord[]; sketchDeletes: string[] } {
  useInkStore.getState().syncSketchesFromDoc(docJson);
  const inkState = useInkStore.getState();
  if (
    inkState.sketchEntries.size === 0 &&
    inkState.savedSketchIds.size === 0 &&
    inkState.dirtySketchIds.size === 0
  ) {
    return { sketchUpserts: [], sketchDeletes: [] };
  }

  const { sketchNodeIds, blockIds } = collectDocSketchReferences(docJson);
  const sketchUpserts: SketchRecord[] = [];
  const sketchDeletes: string[] = [];
  const handledIds = new Set<string>();

  for (const entry of inkState.sketchEntries.values()) {
    handledIds.add(entry.id);
    const isReferenced =
      entry.anchorBlock === 'self'
        ? sketchNodeIds.has(entry.id)
        : blockIds.has(entry.anchorBlock) && entry.strokes.length > 0;
    if (isReferenced) {
      if (
        inkState.dirtySketchIds.has(entry.id) ||
        !inkState.savedSketchIds.has(entry.id)
      ) {
        sketchUpserts.push(toSketchRecord(entry, pageId));
      }
    } else if (inkState.savedSketchIds.has(entry.id)) {
      sketchDeletes.push(entry.id);
    }
  }

  for (const id of inkState.savedSketchIds) {
    if (!handledIds.has(id)) {
      sketchDeletes.push(id);
    }
  }

  return { sketchUpserts, sketchDeletes };
}

function collectInkSyncDelta(
  docJson: string,
  pageId: string,
): { inkUpserts: InkWordRecord[]; inkDeletes: string[] } {
  const inkState = useInkStore.getState();
  if (
    inkState.words.size === 0 &&
    inkState.savedWordIds.size === 0 &&
    inkState.dirtyWordIds.size === 0
  ) {
    return { inkUpserts: [], inkDeletes: [] };
  }

  const referencedIds = collectReferencedInkWordIds(docJson);
  const inkUpserts: InkWordRecord[] = [];
  const inkDeletes: string[] = [];

  for (const id of referencedIds) {
    if (inkState.dirtyWordIds.has(id) || !inkState.savedWordIds.has(id)) {
      const entry = inkState.words.get(id);
      if (entry) {
        inkUpserts.push(toInkWordRecord(entry, pageId));
      }
    }
  }

  for (const id of inkState.savedWordIds) {
    if (!referencedIds.has(id)) {
      inkDeletes.push(id);
    }
  }

  for (const id of inkState.dirtyWordIds) {
    if (!referencedIds.has(id) && !inkState.savedWordIds.has(id)) {
      inkDeletes.push(id);
    }
  }

  return { inkUpserts, inkDeletes };
}

export interface PageState {
  activePage: PageData | null;
  saveStatus: SaveStatus;
  saveError: string | null;
  zoom: number;
  dbStatus: DbStatus | null;
  checkpointNotice: string | null;
  templates: TemplateRecord[];
  loading: boolean;
  lastPageOpenMs: number | null;
  dirtySinceCheckpoint: boolean;
  openPage: (id: string | null) => Promise<void>;
  flushSave: () => Promise<void>;
  updateTitle: (title: string) => void;
  updateBodyText: (text: string) => void;
  updateDocJson: (docJson: string, headings: HeadingRecord[]) => void;
  loadTemplates: () => Promise<TemplateRecord[]>;
  upsertTemplate: (id: string, name: string, docJson: string) => Promise<void>;
  deleteTemplate: (id: string) => Promise<void>;
  createPageFromTemplate: (
    templateId: string,
    title?: string,
  ) => Promise<string>;
  createCheckpoint: (label?: string) => Promise<number | null>;
  savePeriodicCheckpoint: () => Promise<number | null>;
  restorePageVersion: (versionId: number) => Promise<PageData | null>;
  refreshActiveRecognition: () => Promise<void>;
  dismissCheckpointNotice: () => void;
  clearSaveError: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  zoomReset: () => void;
  setZoom: (zoom: number) => void;
  refreshDbStatus: () => Promise<DbStatus>;
  restoreBackup: () => Promise<void>;
  chooseDbFolder: (path: string) => Promise<void>;
  reset: () => void;
}

let openSeq = 0;

async function decodeAndLoadPage(
  page: PageData,
  seq: number,
  setState: (partial: Partial<PageState>) => void,
): Promise<boolean> {
  const decodeStart = performance.now();
  const strokeWidths = useSettingsStore.getState().strokeWidths;
  const { sketchRevs, blockSketchRevs } = collectDocSketchReferences(
    page.docJson,
  );
  const [decodedWords, decodedSketches] = await Promise.all([
    page.inkWords.length > 0
      ? Promise.all(
          page.inkWords.map(async (record): Promise<InkWordCacheEntry> => {
            const level = clampSizeLevel(record.sizeLevel);
            const strokeWidth = strokeWidths[level];
            const svgPath = await outlineFromEncoded(
              record.strokes,
              strokeWidth,
            );
            return {
              id: record.id,
              pageId: record.pageId,
              sizeLevel: level,
              color: clampInkColor(record.color),
              width: record.width,
              height: record.height,
              baseline: record.baseline,
              strokesBytes: [...record.strokes],
              rawStrokesBytes: [...record.rawStrokes],
              svgPath,
              recognizedText: record.recognizedText,
            };
          }),
        )
      : Promise.resolve<InkWordCacheEntry[]>([]),
    page.sketches.length > 0
      ? Promise.all(
          page.sketches.map(async (record): Promise<SketchCacheEntry> => {
            const strokes = await decodeSketchStrokes(record.strokes);
            const rev =
              record.anchorBlock === 'self'
                ? (sketchRevs.get(record.id) ?? 1)
                : (blockSketchRevs.get(record.anchorBlock) ?? 1);
            return {
              id: record.id,
              pageId: record.pageId,
              anchorBlock: record.anchorBlock,
              heightLines: record.heightLines,
              rev,
              strokes,
            };
          }),
        )
      : Promise.resolve<SketchCacheEntry[]>([]),
  ]);
  const openDurationMs = performance.now() - decodeStart;
  if (seq !== openSeq) {
    return false;
  }
  recordOpenBatchTiming(openDurationMs);
  useInkStore
    .getState()
    .loadPageInk(page.id, decodedWords, page.sketches, decodedSketches);
  saveQueue.reset(page.id, page.rev);
  useHistoryStore.getState().visit(page.id);
  setState({
    activePage: page,
    zoom: usePageMetaStore.getState().zoom[page.id] ?? 1,
    saveStatus: 'saved',
    saveError: null,
    loading: false,
    lastPageOpenMs: openDurationMs,
    dirtySinceCheckpoint: false,
  });
  return true;
}

const saveQueue = new SaveQueue({
  debounceMs: 300,
  saveFn: async (payload) => {
    const inkState = useInkStore.getState();
    const expectedVersions = new Map<string, number>();
    for (const w of payload.inkUpserts) {
      expectedVersions.set(w.id, inkState.wordVersions.get(w.id) ?? 0);
    }
    const expectedSketchVersions = new Map<string, number>();
    for (const s of payload.sketchUpserts) {
      expectedSketchVersions.set(s.id, inkState.sketchVersions.get(s.id) ?? 0);
    }
    const newRev = await savePage(payload);
    if (useInkStore.getState().pageId === payload.id) {
      const store = useInkStore.getState();
      store.markSaved(
        payload.inkUpserts.map((w) => w.id),
        payload.inkDeletes,
        expectedVersions,
      );
      store.markSketchesSaved(
        payload.sketchUpserts.map((s) => s.id),
        payload.sketchDeletes,
        expectedSketchVersions,
      );
    }
    return newRev;
  },
  onStatusChange: (status, error) => {
    usePageStore.setState({ saveStatus: status, saveError: error });
  },
  onSaved: (pageId, newRev) => {
    useSavedStore.getState().flash();
    usePageStore.setState((state) => {
      if (!state.activePage || state.activePage.id !== pageId) {
        return state;
      }
      return {
        activePage: {
          ...state.activePage,
          rev: newRev,
          updatedAt: Date.now(),
        },
      };
    });
  },
});

interface PendingZoom {
  pageId: string;
  zoom: number;
}

let pendingZoom: PendingZoom | null = null;
let zoomTimer: ReturnType<typeof setTimeout> | null = null;

function flushPendingZoom(): void {
  if (zoomTimer !== null) {
    clearTimeout(zoomTimer);
    zoomTimer = null;
  }
  const pending = pendingZoom;
  pendingZoom = null;
  if (pending !== null) {
    void usePageMetaStore
      .getState()
      .saveZoom(pending.pageId, pending.zoom)
      .catch(() => undefined);
  }
}

function scheduleZoomPersist(): void {
  const { activePage, zoom } = usePageStore.getState();
  if (activePage === null) {
    return;
  }
  if (pendingZoom !== null && pendingZoom.pageId !== activePage.id) {
    flushPendingZoom();
  }
  pendingZoom = { pageId: activePage.id, zoom };
  if (zoomTimer !== null) {
    clearTimeout(zoomTimer);
  }
  zoomTimer = setTimeout(flushPendingZoom, ZOOM_PERSIST_DELAY_MS);
}

export const usePageStore = create<PageState>((set, get) => ({
  activePage: null,
  saveStatus: 'saved',
  saveError: null,
  zoom: 1.0,
  dbStatus: null,
  checkpointNotice: null,
  templates: [],
  loading: false,
  lastPageOpenMs: null,
  dirtySinceCheckpoint: false,

  openPage: async (id) => {
    const seq = ++openSeq;
    const current = get().activePage;
    const shouldAutoCheckpoint = get().dirtySinceCheckpoint;
    if (current !== null && current.id !== id) {
      try {
        await saveQueue.flush();
      } catch {
        set({ saveStatus: 'error' });
      }
      if (shouldAutoCheckpoint) {
        set({ dirtySinceCheckpoint: false });
        void checkpoint(current.id, 'Auto checkpoint').catch(() => undefined);
      }
    }

    if (seq !== openSeq) {
      return;
    }

    if (id === null) {
      saveQueue.reset('', 0);
      useInkStore.getState().loadPageInk(null, [], []);
      set({
        activePage: null,
        saveStatus: 'saved',
        saveError: null,
        loading: false,
        lastPageOpenMs: null,
        dirtySinceCheckpoint: false,
      });
      return;
    }

    set({ loading: true });
    try {
      const page = await getPage(id);
      if (seq !== openSeq) {
        return;
      }
      await decodeAndLoadPage(page, seq, set);
    } catch (error) {
      if (seq !== openSeq) {
        return;
      }
      const message =
        error instanceof Error ? error.message : 'Failed to open page';
      set({ loading: false, saveStatus: 'error', saveError: message });
      throw error;
    }
  },

  flushSave: async () => {
    await saveQueue.flush();
  },

  updateTitle: (title) => {
    const activePage = get().activePage;
    if (!activePage) {
      return;
    }
    set({
      activePage: {
        ...activePage,
        title,
      },
      dirtySinceCheckpoint: true,
    });
    useTreeStore.getState().updatePageTitleLocal(activePage.id, title);
    const { inkUpserts, inkDeletes } = collectInkSyncDelta(
      activePage.docJson,
      activePage.id,
    );
    const { sketchUpserts, sketchDeletes } = collectSketchSyncDelta(
      activePage.docJson,
      activePage.id,
    );
    saveQueue.enqueue({
      id: activePage.id,
      title,
      docJson: activePage.docJson,
      inkUpserts,
      inkDeletes,
      sketchUpserts,
      sketchDeletes,
      headings: extractHeadings(activePage.docJson),
    });
  },

  updateBodyText: (text) => {
    const activePage = get().activePage;
    if (!activePage) {
      return;
    }
    const docJson = buildDocJsonFromText(text, activePage.docJson);
    set({
      activePage: {
        ...activePage,
        docJson,
      },
      dirtySinceCheckpoint: true,
    });
    const { inkUpserts, inkDeletes } = collectInkSyncDelta(
      docJson,
      activePage.id,
    );
    const { sketchUpserts, sketchDeletes } = collectSketchSyncDelta(
      docJson,
      activePage.id,
    );
    saveQueue.enqueue({
      id: activePage.id,
      title: activePage.title,
      docJson,
      inkUpserts,
      inkDeletes,
      sketchUpserts,
      sketchDeletes,
      headings: extractHeadings(docJson),
    });
  },

  updateDocJson: (docJson, headings) => {
    const activePage = get().activePage;
    if (!activePage) {
      return;
    }
    set({
      activePage: {
        ...activePage,
        docJson,
      },
      dirtySinceCheckpoint: true,
    });
    const { inkUpserts, inkDeletes } = collectInkSyncDelta(
      docJson,
      activePage.id,
    );
    const { sketchUpserts, sketchDeletes } = collectSketchSyncDelta(
      docJson,
      activePage.id,
    );
    saveQueue.enqueue({
      id: activePage.id,
      title: activePage.title,
      docJson,
      inkUpserts,
      inkDeletes,
      sketchUpserts,
      sketchDeletes,
      headings,
    });
  },

  loadTemplates: async () => {
    const templates = await listTemplates();
    set({ templates });
    return templates;
  },

  upsertTemplate: async (id, name, docJson) => {
    await upsertTemplate(id, name, docJson);
    await get().loadTemplates();
  },

  deleteTemplate: async (id) => {
    await deleteTemplate(id);
    await get().loadTemplates();
  },

  createPageFromTemplate: async (templateId, title = 'Untitled') => {
    const activePage = get().activePage;
    const sectionId = activePage
      ? activePage.sectionId
      : await useTreeStore.getState().ensureDefaultSection();
    const pageId = await useTreeStore
      .getState()
      .createPage(sectionId, title, templateId);
    await get().openPage(pageId);
    return pageId;
  },

  createCheckpoint: async (label) => {
    const activePage = get().activePage;
    if (!activePage) {
      return null;
    }
    await saveQueue.flush();
    const versionId = await checkpoint(activePage.id, label ?? null);
    set({
      dirtySinceCheckpoint: false,
      checkpointNotice: label
        ? `Checkpoint "${label}" saved`
        : 'Checkpoint saved',
    });
    return versionId;
  },

  savePeriodicCheckpoint: async () => {
    const activePage = get().activePage;
    if (!activePage || !get().dirtySinceCheckpoint) {
      return null;
    }
    try {
      await saveQueue.flush();
      set({ dirtySinceCheckpoint: false });
      return await checkpoint(activePage.id, 'Periodic checkpoint');
    } catch {
      return null;
    }
  },

  restorePageVersion: async (versionId) => {
    const seq = ++openSeq;
    try {
      await saveQueue.flush();
    } catch {
      set({ saveStatus: 'error' });
    }
    const restored = await restoreVersion(versionId);
    if (seq !== openSeq) {
      return null;
    }
    const loaded = await decodeAndLoadPage(restored, seq, set);
    if (!loaded) {
      return null;
    }
    await useTreeStore.getState().loadTree();
    set({ checkpointNotice: 'Version restored' });
    return restored;
  },

  refreshActiveRecognition: async () => {
    const activePage = get().activePage;
    if (!activePage) {
      return;
    }
    const latest = await getPage(activePage.id);
    if (get().activePage?.id !== latest.id) {
      return;
    }
    useInkStore.getState().applyRecognizedTexts(latest.inkWords);
    set((state) => {
      if (!state.activePage || state.activePage.id !== latest.id) {
        return state;
      }
      return {
        activePage: {
          ...state.activePage,
          inkWords: latest.inkWords,
        },
      };
    });
  },

  dismissCheckpointNotice: () => set({ checkpointNotice: null }),

  clearSaveError: () => set({ saveError: null, saveStatus: 'saved' }),

  zoomIn: () => {
    set((state) => ({ zoom: clampZoom(state.zoom + ZOOM_STEP) }));
    scheduleZoomPersist();
  },

  zoomOut: () => {
    set((state) => ({ zoom: clampZoom(state.zoom - ZOOM_STEP) }));
    scheduleZoomPersist();
  },

  zoomReset: () => {
    set({ zoom: 1.0 });
    scheduleZoomPersist();
  },

  setZoom: (zoom) => {
    set({ zoom: clampZoom(zoom) });
    scheduleZoomPersist();
  },

  refreshDbStatus: async () => {
    const dbStatus = await getDbStatus();
    set({ dbStatus });
    return dbStatus;
  },

  restoreBackup: async () => {
    const dbStatus = await restoreLatestBackup();
    saveQueue.reset('', 0);
    set({ dbStatus });
    await useTreeStore.getState().loadTree();
    const pages = useTreeStore.getState().getFlatPageOrder();
    const currentId = get().activePage?.id;
    const nextId =
      currentId && pages.some((p) => p.id === currentId)
        ? currentId
        : (pages[0]?.id ?? null);
    await get().openPage(nextId);
    set({ checkpointNotice: 'Restored latest database backup' });
  },

  chooseDbFolder: async (path) => {
    await saveQueue.flush();
    const dbStatus = await chooseDbFolder(path);
    saveQueue.reset('', 0);
    set({ dbStatus });
    await useTreeStore.getState().loadTree();
    const pages = useTreeStore.getState().getFlatPageOrder();
    const currentId = get().activePage?.id;
    const nextId =
      currentId && pages.some((p) => p.id === currentId)
        ? currentId
        : (pages[0]?.id ?? null);
    await get().openPage(nextId);
  },

  reset: () => {
    openSeq += 1;
    saveQueue.reset('', 0);
    useInkStore.getState().reset();
    set({
      activePage: null,
      saveStatus: 'saved',
      saveError: null,
      zoom: 1.0,
      dbStatus: null,
      checkpointNotice: null,
      templates: [],
      loading: false,
      lastPageOpenMs: null,
      dirtySinceCheckpoint: false,
    });
  },
}));
