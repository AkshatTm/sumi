import { invoke } from '@tauri-apps/api/core';
import { generateKeyBetween } from 'fractional-indexing';
import { ulid } from 'ulid';
import type {
  BacklinkSummary,
  DbStatus,
  FixtureLine,
  ImagePayload,
  InkWordRecord,
  NodeKind,
  NotebookFonts,
  NotebookNode,
  PageData,
  PageMeta,
  PageSummary,
  PageVersionSnapshot,
  PageVersionSummary,
  RecognitionStatus,
  RuntimeInfo,
  SavePagePayload,
  SearchHit,
  SearchMatchField,
  SectionNode,
  SketchRecord,
  TemplateRecord,
  TrashedPage,
  TreeResponse,
} from './types';

export interface SaveFixtureResult {
  via: 'tauri' | 'download';
  location: string;
}

export interface CreateNotebookOptions {
  sortKey?: string | undefined;
  defaultCodeLang?: string | undefined;
  ruleSpacing?: number | undefined;
}

export interface CreateSectionOptions {
  sortKey?: string | undefined;
}

export interface CreatePageOptions {
  sortKey?: string | undefined;
  docJson?: string | undefined;
}

export interface MemoryAdapterOptions {
  empty?: boolean | undefined;
}

export interface IpcAdapter {
  getRuntimeInfo: () => Promise<RuntimeInfo>;
  saveFixtureLine: (fixture: FixtureLine) => Promise<SaveFixtureResult>;
  listTree: () => Promise<TreeResponse>;
  createNotebook: (
    name: string,
    options?: CreateNotebookOptions,
  ) => Promise<string>;
  createSection: (
    notebookId: string,
    name: string,
    options?: CreateSectionOptions,
  ) => Promise<string>;
  createPage: (
    sectionId: string,
    title: string,
    template?: string | null,
    options?: CreatePageOptions,
  ) => Promise<string>;
  renameNode: (kind: NodeKind, id: string, name: string) => Promise<void>;
  moveNode: (
    kind: NodeKind,
    id: string,
    newParentId: string | null,
    sortKey: string,
  ) => Promise<void>;
  deleteNotebook: (id: string) => Promise<void>;
  deleteSection: (id: string) => Promise<void>;
  setNotebookRuleSpacing: (id: string, ruleSpacing: number) => Promise<void>;
  trashPage: (id: string) => Promise<void>;
  restorePage: (id: string) => Promise<void>;
  listTrash: () => Promise<TrashedPage[]>;
  getNotebookFonts: (notebookId: string) => Promise<NotebookFonts>;
  setNotebookFonts: (
    notebookId: string,
    fontFamily: string,
    codeFont: string,
  ) => Promise<NotebookFonts>;
  purgeTrash: (id?: string) => Promise<void>;
  getPage: (id: string) => Promise<PageData>;
  savePage: (payload: SavePagePayload) => Promise<number>;
  saveDraft: (pageId: string, strokes: number[]) => Promise<void>;
  getDraft: (pageId: string) => Promise<number[] | null>;
  clearDraft: (pageId: string) => Promise<void>;
  checkpoint: (pageId: string, label?: string | null) => Promise<number>;
  listVersions: (pageId: string) => Promise<PageVersionSummary[]>;
  getVersionSnapshot: (versionId: number) => Promise<PageVersionSnapshot>;
  restoreVersion: (versionId: number) => Promise<PageData>;
  getSettings: () => Promise<Record<string, string>>;
  setSetting: (key: string, value: string) => Promise<void>;
  getDbStatus: () => Promise<DbStatus>;
  runBackupNow: () => Promise<DbStatus>;
  restoreLatestBackup: () => Promise<DbStatus>;
  chooseDbFolder: (folderPath: string) => Promise<DbStatus>;
  listTemplates: () => Promise<TemplateRecord[]>;
  upsertTemplate: (id: string, name: string, docJson: string) => Promise<void>;
  deleteTemplate: (id: string) => Promise<void>;
  search: (query: string, calloutKind?: string | null) => Promise<SearchHit[]>;
  listBacklinks: (pageId: string) => Promise<BacklinkSummary[]>;
  getRecognitionStatus: () => Promise<RecognitionStatus>;
  triggerRecognitionNow: (pageId?: string | null) => Promise<number>;
  saveImage: (
    pageId: string,
    mime: string,
    width: number,
    height: number,
    dataBase64: string,
  ) => Promise<string>;
  getImage: (id: string) => Promise<ImagePayload>;
  duplicatePage: (id: string) => Promise<string>;
  listPageMeta: () => Promise<PageMeta[]>;
  setPageStarred: (id: string, starred: boolean) => Promise<void>;
  setPageZoom: (id: string, zoom: number) => Promise<void>;
}

interface StoredVersion {
  summary: PageVersionSummary;
  snapshot: {
    title: string;
    docJson: string;
    inkWords: InkWordRecord[];
    sketches: SketchRecord[];
  };
}

interface StoredNotebook {
  id: string;
  name: string;
  sortKey: string;
  defaultCodeLang: string;
  ruleSpacing: number;
  createdAt: number;
  updatedAt: number;
}

interface StoredSection {
  id: string;
  notebookId: string;
  name: string;
  sortKey: string;
  createdAt: number;
  updatedAt: number;
}

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MEMORY_IMAGE_MIMES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
];

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function compareSortKeys(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

export function createEmptyDocJson(initialText = ''): string {
  const paragraphId = ulid();
  return JSON.stringify({
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { id: paragraphId, level: 1 },
        content:
          initialText.length > 0 ? [{ type: 'text', text: initialText }] : [],
      },
    ],
  });
}

function cloneInkWord(word: InkWordRecord): InkWordRecord {
  return {
    ...word,
    strokes: [...word.strokes],
    rawStrokes: [...word.rawStrokes],
  };
}

function cloneSketch(sketch: SketchRecord): SketchRecord {
  return {
    ...sketch,
    strokes: [...sketch.strokes],
  };
}

function clonePageData(page: PageData): PageData {
  return {
    ...page,
    inkWords: page.inkWords.map(cloneInkWord),
    sketches: page.sketches.map(cloneSketch),
  };
}

function triggerFixtureDownload(fixture: FixtureLine): string {
  const safeId =
    fixture.id.trim().length > 0 ? fixture.id.trim() : 'fixture-line';
  const filename = `${safeId}.json`;
  if (
    typeof document !== 'undefined' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  ) {
    const payload = `${JSON.stringify(fixture, null, 2)}\n`;
    const blob = new Blob([payload], { type: 'application/json' });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);
  }
  return filename;
}

function createTauriIpcAdapter(): IpcAdapter {
  return {
    getRuntimeInfo: () => invoke<RuntimeInfo>('get_runtime_info'),
    saveFixtureLine: async (fixture) => {
      const location = await invoke<string>('save_fixture_line', { fixture });
      return { via: 'tauri', location };
    },
    listTree: () => invoke<TreeResponse>('list_tree'),
    createNotebook: async (name, options) => {
      const id = await invoke<string>('create_notebook', {
        name,
        sortKey: options?.sortKey ?? null,
      });
      if (options?.ruleSpacing !== undefined) {
        await invoke<void>('set_notebook_rule_spacing', {
          id,
          ruleSpacing: options.ruleSpacing,
        });
      }
      return id;
    },
    createSection: (notebookId, name, options) =>
      invoke<string>('create_section', {
        notebookId,
        name,
        sortKey: options?.sortKey ?? null,
      }),
    createPage: (sectionId, title, template, options) =>
      invoke<string>('create_page', {
        sectionId,
        title,
        template: template ?? null,
        sortKey: options?.sortKey ?? null,
      }),
    renameNode: (kind, id, name) =>
      invoke<void>('rename_node', { kind, id, name }),
    moveNode: (kind, id, newParentId, sortKey) =>
      invoke<void>('move_node', { kind, id, newParentId, sortKey }),
    deleteNotebook: (id) => invoke<void>('delete_notebook', { id }),
    deleteSection: (id) => invoke<void>('delete_section', { id }),
    setNotebookRuleSpacing: (id, ruleSpacing) =>
      invoke<void>('set_notebook_rule_spacing', { id, ruleSpacing }),
    trashPage: (id) => invoke<void>('trash_page', { id }),
    restorePage: (id) => invoke<void>('restore_page', { id }),
    listTrash: () => invoke<TrashedPage[]>('list_trash'),
    getNotebookFonts: (notebookId) =>
      invoke<NotebookFonts>('get_notebook_fonts', { notebookId }),
    setNotebookFonts: (notebookId, fontFamily, codeFont) =>
      invoke<NotebookFonts>('set_notebook_fonts', {
        notebookId,
        fontFamily,
        codeFont,
      }),
    purgeTrash: (id) =>
      invoke<void>('purge_trash', id !== undefined ? { id } : {}),
    getPage: (id) => invoke<PageData>('get_page', { id }),
    savePage: (payload) => invoke<number>('save_page', { payload }),
    saveDraft: (pageId, strokes) =>
      invoke<void>('save_draft', { pageId, strokes }),
    getDraft: (pageId) => invoke<number[] | null>('get_draft', { pageId }),
    clearDraft: (pageId) => invoke<void>('clear_draft', { pageId }),
    checkpoint: (pageId, label) =>
      invoke<number>('checkpoint', { pageId, label: label ?? null }),
    listVersions: (pageId) =>
      invoke<PageVersionSummary[]>('list_versions', { pageId }),
    getVersionSnapshot: (versionId) =>
      invoke<PageVersionSnapshot>('get_version_snapshot', { versionId }),
    restoreVersion: (versionId) =>
      invoke<PageData>('restore_version', { versionId }),
    getSettings: () => invoke<Record<string, string>>('get_settings'),
    setSetting: (key, value) => invoke<void>('set_setting', { key, value }),
    getDbStatus: () => invoke<DbStatus>('get_db_status'),
    runBackupNow: () => invoke<DbStatus>('run_backup_now'),
    restoreLatestBackup: () => invoke<DbStatus>('restore_latest_backup'),
    chooseDbFolder: (folderPath) =>
      invoke<DbStatus>('choose_db_folder', { folderPath }),
    listTemplates: () => invoke<TemplateRecord[]>('list_templates'),
    upsertTemplate: async (id, name, docJson) => {
      await invoke<TemplateRecord>('upsert_template', { id, name, docJson });
    },
    deleteTemplate: (id) => invoke<void>('delete_template', { id }),
    search: (query, calloutKind) =>
      invoke<SearchHit[]>('search', {
        query,
        calloutKind: calloutKind ?? null,
      }),
    listBacklinks: (pageId) =>
      invoke<BacklinkSummary[]>('list_backlinks', { pageId }),
    getRecognitionStatus: () =>
      invoke<RecognitionStatus>('get_recognition_status'),
    triggerRecognitionNow: (pageId) =>
      invoke<number>('trigger_recognition_now', { pageId: pageId ?? null }),
    saveImage: (pageId, mime, width, height, dataBase64) =>
      invoke<string>('save_image', {
        pageId,
        mime,
        width,
        height,
        dataBase64,
      }),
    getImage: (id) => invoke<ImagePayload>('get_image', { id }),
    duplicatePage: (id) => invoke<string>('duplicate_page', { id }),
    listPageMeta: () => invoke<PageMeta[]>('list_page_meta'),
    setPageStarred: (id, starred) =>
      invoke<void>('set_page_starred', { id, starred }),
    setPageZoom: (id, zoom) => invoke<void>('set_page_zoom', { id, zoom }),
  };
}

const DEFAULT_TEMPLATES: readonly TemplateRecord[] = [
  {
    id: 'blank',
    name: 'Blank',
    docJson:
      '{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000101","level":1}}]}',
  },
  {
    id: 'algorithm',
    name: 'Algorithm topic',
    docJson:
      '{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000201","level":2},"content":[{"type":"text","text":"Intuition"}]},{"type":"callout","attrs":{"id":"01J00000000000000000000202","kind":"key"},"content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000203","level":1},"content":[{"type":"text","text":"Core invariant"}]}]},{"type":"paragraph","attrs":{"id":"01J00000000000000000000204","level":2},"content":[{"type":"text","text":"Implementation"}]},{"type":"codeBlock","attrs":{"id":"01J00000000000000000000205","language":"cpp","collapsed":false}},{"type":"callout","attrs":{"id":"01J00000000000000000000206","kind":"complexity"},"content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000207","level":1},"content":[{"type":"text","text":"Time: O(...) Space: O(...)"}]}]},{"type":"callout","attrs":{"id":"01J00000000000000000000208","kind":"edge"},"content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000209","level":1},"content":[{"type":"text","text":"Edge cases"}]}]},{"type":"toggle","attrs":{"id":"01J00000000000000000000210","open":false,"summary":"Dry run and test cases"},"content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000211","level":1}}]}]}',
  },
  {
    id: 'rust-concept',
    name: 'Rust concept',
    docJson:
      '{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000301","level":2},"content":[{"type":"text","text":"Concept"}]},{"type":"paragraph","attrs":{"id":"01J00000000000000000000302","level":1}},{"type":"codeBlock","attrs":{"id":"01J00000000000000000000303","language":"rust","collapsed":false}},{"type":"callout","attrs":{"id":"01J00000000000000000000304","kind":"key"},"content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000305","level":1},"content":[{"type":"text","text":"Ownership and lifetime rule"}]}]},{"type":"callout","attrs":{"id":"01J00000000000000000000306","kind":"mistake"},"content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000307","level":1},"content":[{"type":"text","text":"Common compiler pitfall"}]}]},{"type":"toggle","attrs":{"id":"01J00000000000000000000308","open":false,"summary":"Examples and notes"},"content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000309","level":1}}]}]}',
  },
  {
    id: 'system-design',
    name: 'System design',
    docJson:
      '{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000401","level":2},"content":[{"type":"text","text":"Requirements and scale"}]},{"type":"paragraph","attrs":{"id":"01J00000000000000000000402","level":1}},{"type":"paragraph","attrs":{"id":"01J00000000000000000000403","level":2},"content":[{"type":"text","text":"Architecture"}]},{"type":"paragraph","attrs":{"id":"01J00000000000000000000404","level":1}},{"type":"callout","attrs":{"id":"01J00000000000000000000405","kind":"note"},"content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000406","level":1},"content":[{"type":"text","text":"Trade-offs and bottlenecks"}]}]},{"type":"toggle","attrs":{"id":"01J00000000000000000000407","open":false,"summary":"Deep dive"},"content":[{"type":"paragraph","attrs":{"id":"01J00000000000000000000408","level":1}}]}]}',
  },
];

function rewriteBlockIdsRecursive(node: unknown): void {
  if (typeof node !== 'object' || node === null) {
    return;
  }
  const obj = node as Record<string, unknown>;
  if (typeof obj.attrs === 'object' && obj.attrs !== null) {
    const attrs = obj.attrs as Record<string, unknown>;
    if ('id' in attrs) {
      attrs.id = ulid();
    }
  }
  if (Array.isArray(obj.content)) {
    for (const child of obj.content) {
      rewriteBlockIdsRecursive(child);
    }
  }
}

function instantiateTemplateDocJson(docJson: string): string {
  try {
    const parsed = JSON.parse(docJson) as unknown;
    rewriteBlockIdsRecursive(parsed);
    return JSON.stringify(parsed);
  } catch {
    return createEmptyDocJson();
  }
}

const PAGE_LINK_PREFIX = 'sumi://page/';

function extractPageIdFromHref(href: string): string {
  if (!href.startsWith(PAGE_LINK_PREFIX)) {
    return '';
  }
  const raw = href.slice(PAGE_LINK_PREFIX.length);
  const stopIdx = raw.search(/[/?#]/);
  return stopIdx === -1 ? raw.trim() : raw.slice(0, stopIdx).trim();
}

function extractPageLinkTargetsFromDoc(docJson: string): Set<string> {
  const targets = new Set<string>();
  const walk = (node: unknown) => {
    if (typeof node !== 'object' || node === null) {
      return;
    }
    const obj = node as {
      marks?: unknown;
      content?: unknown;
    };
    if (Array.isArray(obj.marks)) {
      for (const rawMark of obj.marks) {
        if (typeof rawMark !== 'object' || rawMark === null) {
          continue;
        }
        const mark = rawMark as {
          type?: unknown;
          attrs?: Record<string, unknown> | undefined;
        };
        if (mark.type !== 'pageLink' || !mark.attrs) {
          continue;
        }
        const rawPageId =
          typeof mark.attrs.pageId === 'string' ? mark.attrs.pageId.trim() : '';
        const rawHref =
          typeof mark.attrs.href === 'string' ? mark.attrs.href.trim() : '';
        const resolved =
          rawPageId.length > 0 ? rawPageId : extractPageIdFromHref(rawHref);
        if (resolved.length > 0) {
          targets.add(resolved);
        }
      }
    }
    if (Array.isArray(obj.content)) {
      for (const child of obj.content) {
        walk(child);
      }
    }
  };

  try {
    walk(JSON.parse(docJson) as unknown);
  } catch {
    return targets;
  }
  return targets;
}

interface ExtractedCalloutSegment {
  blockId: string;
  kind: string;
  text: string;
}

interface ExtractedBlockSegment {
  blockId: string;
  text: string;
}

interface ExtractedInkSegment {
  wordId: string;
  blockId: string | null;
  text: string;
  calloutKind: string | null;
}

interface ExtractedSearchContent {
  callouts: ExtractedCalloutSegment[];
  codes: ExtractedBlockSegment[];
  bodies: ExtractedBlockSegment[];
  inks: ExtractedInkSegment[];
}

function extractSearchableContent(page: PageData): ExtractedSearchContent {
  const inkTextById = new Map<string, string>();
  for (const word of page.inkWords) {
    if (word.recognizedText !== null && word.recognizedText.trim().length > 0) {
      inkTextById.set(word.id, word.recognizedText.trim());
    }
  }

  const callouts: ExtractedCalloutSegment[] = [];
  const codes: ExtractedBlockSegment[] = [];
  const bodies: ExtractedBlockSegment[] = [];
  const inks: ExtractedInkSegment[] = [];
  const visitedInkIds = new Set<string>();

  const collectPlainText = (
    node: unknown,
    currentBlockId: string | null,
    activeCalloutKind: string | null,
    outParts: string[],
  ): void => {
    if (typeof node !== 'object' || node === null) {
      return;
    }
    const obj = node as {
      type?: unknown;
      text?: unknown;
      attrs?: Record<string, unknown> | undefined;
      content?: unknown;
    };
    const nodeType = typeof obj.type === 'string' ? obj.type : '';
    const nodeBlockId =
      typeof obj.attrs?.id === 'string' && obj.attrs.id.length > 0
        ? obj.attrs.id
        : currentBlockId;

    if (nodeType === 'text') {
      if (typeof obj.text === 'string' && obj.text.length > 0) {
        outParts.push(obj.text);
      }
      return;
    }

    if (nodeType === 'inkWord') {
      const wordId = typeof obj.attrs?.id === 'string' ? obj.attrs.id : '';
      const attrRecognized =
        typeof obj.attrs?.recognizedText === 'string'
          ? obj.attrs.recognizedText.trim()
          : '';
      const storedRecognized =
        wordId.length > 0 ? (inkTextById.get(wordId) ?? '') : '';
      const recognized =
        storedRecognized.length > 0 ? storedRecognized : attrRecognized;
      if (recognized.length > 0) {
        if (wordId.length > 0) {
          visitedInkIds.add(wordId);
        }
        inks.push({
          wordId,
          blockId: nodeBlockId,
          text: recognized,
          calloutKind: activeCalloutKind,
        });
        outParts.push(recognized);
      }
      return;
    }

    if (nodeType === 'callout') {
      const calloutId = nodeBlockId ?? '';
      const kind =
        typeof obj.attrs?.kind === 'string' && obj.attrs.kind.length > 0
          ? obj.attrs.kind
          : 'key';
      const parts: string[] = [];
      if (Array.isArray(obj.content)) {
        for (const child of obj.content) {
          collectPlainText(child, calloutId, kind, parts);
        }
      }
      const joined = parts.join(' ').replace(/\s+/g, ' ').trim();
      callouts.push({ blockId: calloutId, kind, text: joined });
      return;
    }

    if (nodeType === 'codeBlock') {
      const codeId = nodeBlockId ?? '';
      const parts: string[] = [];
      if (Array.isArray(obj.content)) {
        for (const child of obj.content) {
          collectPlainText(child, codeId, activeCalloutKind, parts);
        }
      }
      const text = parts.join('');
      if (text.trim().length > 0) {
        codes.push({ blockId: codeId, text });
      }
      return;
    }

    if (nodeType === 'toggle') {
      const toggleId = nodeBlockId ?? '';
      const parts: string[] = [];
      if (typeof obj.attrs?.summary === 'string' && obj.attrs.summary.trim()) {
        parts.push(obj.attrs.summary.trim());
      }
      if (Array.isArray(obj.content)) {
        for (const child of obj.content) {
          collectPlainText(child, toggleId, activeCalloutKind, parts);
        }
      }
      const text = parts.join(' ').replace(/\s+/g, ' ').trim();
      if (text.length > 0) {
        bodies.push({ blockId: toggleId, text });
      }
      return;
    }

    if (nodeType === 'paragraph') {
      const paraId = nodeBlockId ?? '';
      const parts: string[] = [];
      if (Array.isArray(obj.content)) {
        for (const child of obj.content) {
          collectPlainText(child, paraId, activeCalloutKind, parts);
        }
      }
      const text = parts.join(' ').replace(/\s+/g, ' ').trim();
      if (activeCalloutKind !== null) {
        if (text.length > 0) {
          outParts.push(text);
        }
      } else if (text.length > 0) {
        bodies.push({ blockId: paraId, text });
      }
      return;
    }

    if (Array.isArray(obj.content)) {
      for (const child of obj.content) {
        collectPlainText(child, nodeBlockId, activeCalloutKind, outParts);
      }
    }
  };

  try {
    collectPlainText(JSON.parse(page.docJson) as unknown, null, null, []);
  } catch {
    return { callouts, codes, bodies, inks };
  }

  for (const word of page.inkWords) {
    if (
      word.recognizedText !== null &&
      word.recognizedText.trim().length > 0 &&
      !visitedInkIds.has(word.id)
    ) {
      inks.push({
        wordId: word.id,
        blockId: null,
        text: word.recognizedText.trim(),
        calloutKind: null,
      });
    }
  }

  return { callouts, codes, bodies, inks };
}

function containsAllTokens(text: string, tokens: readonly string[]): boolean {
  if (tokens.length === 0) {
    return true;
  }
  const lower = text.toLowerCase();
  return tokens.every((token) => lower.includes(token));
}

function buildSearchSnippet(rawText: string, firstToken: string): string {
  const clean = rawText.replace(/\s+/g, ' ').trim();
  if (clean.length === 0) {
    return '';
  }
  if (clean.length <= 100) {
    return clean;
  }
  if (firstToken.length === 0) {
    return `${clean.slice(0, 97)}…`;
  }
  const idx = clean.toLowerCase().indexOf(firstToken.toLowerCase());
  if (idx === -1) {
    return `${clean.slice(0, 97)}…`;
  }
  const start = Math.max(0, idx - 32);
  const end = Math.min(clean.length, start + 96);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
}

interface MemoryAdapterControls {
  setRecognizedText: (
    pageId: string,
    wordId: string,
    recognizedText: string | null,
  ) => boolean;
  setRecognitionStatus: (available: boolean, message: string | null) => void;
  setRecognizer: (
    recognizer: ((word: InkWordRecord) => string | null) | null,
  ) => void;
}

const memoryAdapterControls = new WeakMap<IpcAdapter, MemoryAdapterControls>();

export function createMemoryIpcAdapter(
  options: MemoryAdapterOptions = {},
): IpcAdapter {
  const notebooks = new Map<string, StoredNotebook>();
  const sections = new Map<string, StoredSection>();
  const pages = new Map<string, PageData>();
  const pageLinks = new Map<string, Set<string>>();
  const drafts = new Map<string, number[]>();
  const versions = new Map<number, StoredVersion>();
  const settings = new Map<string, string>([['onboardingComplete', '1']]);
  const notebookFonts = new Map<string, NotebookFonts>();
  const images = new Map<string, { pageId: string; payload: ImagePayload }>();
  const pageMeta = new Map<string, PageMeta>();
  const templates = new Map<string, TemplateRecord>();
  for (const tpl of DEFAULT_TEMPLATES) {
    templates.set(tpl.id, { ...tpl });
  }
  let nextVersionId = 1;
  let recognitionAvailable = true;
  let recognitionMessage: string | null = null;
  let mockRecognizer: ((word: InkWordRecord) => string | null) | null = null;

  const syncPageLinks = (pageId: string, docJson: string) => {
    pageLinks.set(pageId, extractPageLinkTargetsFromDoc(docJson));
  };

  let dbStatus: DbStatus = {
    dbPath: 'C:\\LocalNotes\\sumi.db',
    integrityOk: true,
    lastBackupPath: null,
    lastBackupAt: null,
    backupCount: 0,
  };

  let backupSnapshot: {
    notebooks: StoredNotebook[];
    sections: StoredSection[];
    pages: PageData[];
  } | null = null;

  if (!options.empty) {
    const now = Date.now();
    const nbId = ulid();
    const secId = ulid();
    const pageId = ulid();

    notebooks.set(nbId, {
      id: nbId,
      name: 'DSA',
      sortKey: 'a0',
      defaultCodeLang: 'cpp',
      ruleSpacing: 28,
      createdAt: now,
      updatedAt: now,
    });
    sections.set(secId, {
      id: secId,
      notebookId: nbId,
      name: 'Divide and Conquer',
      sortKey: 'a0',
      createdAt: now,
      updatedAt: now,
    });
    pages.set(pageId, {
      id: pageId,
      sectionId: secId,
      title: 'Quick Sort',
      sortKey: 'a0',
      template: 'algorithm',
      docJson: createEmptyDocJson(
        'Pick a pivot, partition elements around it, and recurse on both halves.',
      ),
      rev: 0,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      inkWords: [],
      sketches: [],
    });
    syncPageLinks(pageId, pages.get(pageId)?.docJson ?? '');
  }

  const adapter: IpcAdapter = {
    getRuntimeInfo: async () => ({
      appName: 'Sumi',
      version: '0.1.0',
      debug: Boolean(import.meta.env?.DEV),
    }),

    saveFixtureLine: async (fixture) => {
      const location = triggerFixtureDownload(fixture);
      return { via: 'download', location };
    },

    listTree: async () => {
      const sortedNotebooks = [...notebooks.values()].sort((a, b) =>
        compareSortKeys(a.sortKey, b.sortKey),
      );
      const sortedSections = [...sections.values()].sort((a, b) =>
        compareSortKeys(a.sortKey, b.sortKey),
      );
      const activePages = [...pages.values()]
        .filter((page) => page.deletedAt === null)
        .sort((a, b) => compareSortKeys(a.sortKey, b.sortKey));

      const sectionsByNotebook = new Map<string, SectionNode[]>();
      const pagesBySection = new Map<string, PageSummary[]>();

      for (const page of activePages) {
        const list = pagesBySection.get(page.sectionId) ?? [];
        list.push({
          id: page.id,
          sectionId: page.sectionId,
          title: page.title,
          sortKey: page.sortKey,
          template: page.template,
          rev: page.rev,
          createdAt: page.createdAt,
          updatedAt: page.updatedAt,
        });
        pagesBySection.set(page.sectionId, list);
      }

      for (const section of sortedSections) {
        const list = sectionsByNotebook.get(section.notebookId) ?? [];
        list.push({
          ...section,
          pages: pagesBySection.get(section.id) ?? [],
        });
        sectionsByNotebook.set(section.notebookId, list);
      }

      const treeNotebooks: NotebookNode[] = sortedNotebooks.map((nb) => ({
        ...nb,
        sections: sectionsByNotebook.get(nb.id) ?? [],
      }));

      const trash = [...pages.values()]
        .filter((page) => page.deletedAt !== null)
        .sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
        .map((page) => ({
          id: page.id,
          sectionId: page.sectionId,
          title: page.title,
          deletedAt: page.deletedAt ?? 0,
          updatedAt: page.updatedAt,
        }));

      return { notebooks: treeNotebooks, trash };
    },

    createNotebook: async (name, opts) => {
      const trimmed = name.trim();
      if (trimmed.length === 0) {
        throw new Error('Notebook name cannot be empty');
      }
      const existing = [...notebooks.values()].sort((a, b) =>
        compareSortKeys(a.sortKey, b.sortKey),
      );
      const lastKey = existing[existing.length - 1]?.sortKey ?? null;
      const sortKey = opts?.sortKey ?? generateKeyBetween(lastKey, null);
      const now = Date.now();
      const id = ulid();
      notebooks.set(id, {
        id,
        name: trimmed,
        sortKey,
        defaultCodeLang: opts?.defaultCodeLang ?? 'cpp',
        ruleSpacing: opts?.ruleSpacing ?? 28,
        createdAt: now,
        updatedAt: now,
      });
      return id;
    },

    createSection: async (notebookId, name, opts) => {
      if (!notebooks.has(notebookId)) {
        throw new Error(`Notebook not found: ${notebookId}`);
      }
      const trimmed = name.trim();
      if (trimmed.length === 0) {
        throw new Error('Section name cannot be empty');
      }
      const existing = [...sections.values()]
        .filter((s) => s.notebookId === notebookId)
        .sort((a, b) => compareSortKeys(a.sortKey, b.sortKey));
      const lastKey = existing[existing.length - 1]?.sortKey ?? null;
      const sortKey = opts?.sortKey ?? generateKeyBetween(lastKey, null);
      const now = Date.now();
      const id = ulid();
      sections.set(id, {
        id,
        notebookId,
        name: trimmed,
        sortKey,
        createdAt: now,
        updatedAt: now,
      });
      return id;
    },

    createPage: async (sectionId, title, template, opts) => {
      if (!sections.has(sectionId)) {
        throw new Error(`Section not found: ${sectionId}`);
      }
      const existing = [...pages.values()]
        .filter((p) => p.sectionId === sectionId && p.deletedAt === null)
        .sort((a, b) => compareSortKeys(a.sortKey, b.sortKey));
      const lastKey = existing[existing.length - 1]?.sortKey ?? null;
      const sortKey = opts?.sortKey ?? generateKeyBetween(lastKey, null);
      const now = Date.now();
      const id = ulid();
      const tpl = template ? templates.get(template) : undefined;
      const resolvedTemplate = tpl ? tpl.id : null;
      const docJson =
        opts?.docJson ??
        (tpl ? instantiateTemplateDocJson(tpl.docJson) : createEmptyDocJson());
      pages.set(id, {
        id,
        sectionId,
        title: title.trim().length > 0 ? title : 'Untitled',
        sortKey,
        template: resolvedTemplate,
        docJson,
        rev: 0,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        inkWords: [],
        sketches: [],
      });
      syncPageLinks(id, docJson);
      return id;
    },

    renameNode: async (kind, id, name) => {
      const trimmed = name.trim();
      if (trimmed.length === 0) {
        throw new Error('Name cannot be empty');
      }
      const now = Date.now();
      if (kind === 'notebook') {
        const nb = notebooks.get(id);
        if (!nb) {
          throw new Error(`Notebook not found: ${id}`);
        }
        nb.name = trimmed;
        nb.updatedAt = now;
        return;
      }
      if (kind === 'section') {
        const sec = sections.get(id);
        if (!sec) {
          throw new Error(`Section not found: ${id}`);
        }
        sec.name = trimmed;
        sec.updatedAt = now;
        return;
      }
      const page = pages.get(id);
      if (!page) {
        throw new Error(`Page not found: ${id}`);
      }
      page.title = trimmed;
      page.updatedAt = now;
    },

    moveNode: async (kind, id, newParentId, sortKey) => {
      const now = Date.now();
      if (kind === 'notebook') {
        const nb = notebooks.get(id);
        if (!nb) {
          throw new Error(`Notebook not found: ${id}`);
        }
        nb.sortKey = sortKey;
        nb.updatedAt = now;
        return;
      }
      if (kind === 'section') {
        const sec = sections.get(id);
        if (!sec) {
          throw new Error(`Section not found: ${id}`);
        }
        if (newParentId !== null) {
          if (!notebooks.has(newParentId)) {
            throw new Error(`Notebook not found: ${newParentId}`);
          }
          sec.notebookId = newParentId;
        }
        sec.sortKey = sortKey;
        sec.updatedAt = now;
        return;
      }
      const page = pages.get(id);
      if (!page) {
        throw new Error(`Page not found: ${id}`);
      }
      if (newParentId !== null) {
        if (!sections.has(newParentId)) {
          throw new Error(`Section not found: ${newParentId}`);
        }
        page.sectionId = newParentId;
      }
      page.sortKey = sortKey;
      page.updatedAt = now;
    },

    deleteNotebook: async (id) => {
      if (!notebooks.has(id)) {
        throw new Error(`Notebook not found: ${id}`);
      }
      notebooks.delete(id);
      for (const [secId, sec] of [...sections.entries()]) {
        if (sec.notebookId === id) {
          sections.delete(secId);
          for (const [pageId, page] of [...pages.entries()]) {
            if (page.sectionId === secId) {
              pages.delete(pageId);
              pageLinks.delete(pageId);
              drafts.delete(pageId);
            }
          }
        }
      }
    },

    deleteSection: async (id) => {
      if (!sections.has(id)) {
        throw new Error(`Section not found: ${id}`);
      }
      sections.delete(id);
      for (const [pageId, page] of [...pages.entries()]) {
        if (page.sectionId === id) {
          pages.delete(pageId);
          pageLinks.delete(pageId);
          drafts.delete(pageId);
        }
      }
    },

    setNotebookRuleSpacing: async (id, ruleSpacing) => {
      const nb = notebooks.get(id);
      if (!nb) {
        throw new Error(`Notebook not found: ${id}`);
      }
      nb.ruleSpacing = ruleSpacing;
      nb.updatedAt = Date.now();
    },

    trashPage: async (id) => {
      const page = pages.get(id);
      if (!page) {
        throw new Error(`Page not found: ${id}`);
      }
      const now = Date.now();
      page.deletedAt = now;
      page.updatedAt = now;
    },

    restorePage: async (id) => {
      const page = pages.get(id);
      if (!page) {
        throw new Error(`Page not found: ${id}`);
      }
      page.deletedAt = null;
      page.updatedAt = Date.now();
    },

    listTrash: async () => {
      const dayMs = 86_400_000;
      const now = Date.now();
      return [...pages.values()]
        .filter((page) => page.deletedAt !== null)
        .sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
        .map((page) => {
          const section = sections.get(page.sectionId);
          const notebook = section ? notebooks.get(section.notebookId) : null;
          const deletedAt = page.deletedAt ?? 0;
          const remaining = deletedAt + 30 * dayMs - now;
          return {
            id: page.id,
            title: page.title,
            notebookName: notebook?.name ?? '',
            sectionName: section?.name ?? '',
            deletedAt,
            daysLeft: remaining <= 0 ? 0 : Math.ceil(remaining / dayMs),
          };
        });
    },

    purgeTrash: async (id) => {
      if (id !== undefined) {
        const page = pages.get(id);
        if (page && page.deletedAt !== null) {
          pages.delete(id);
          pageLinks.delete(id);
          drafts.delete(id);
        }
        return;
      }
      for (const [pageId, page] of [...pages.entries()]) {
        if (page.deletedAt !== null) {
          pages.delete(pageId);
          pageLinks.delete(pageId);
          drafts.delete(pageId);
        }
      }
    },

    getNotebookFonts: async (notebookId) => {
      if (!notebooks.has(notebookId)) {
        throw new Error(`Notebook not found: ${notebookId}`);
      }
      return (
        notebookFonts.get(notebookId) ?? {
          fontFamily: 'Inter',
          codeFont: 'Cascadia Code',
        }
      );
    },

    setNotebookFonts: async (notebookId, fontFamily, codeFont) => {
      if (!notebooks.has(notebookId)) {
        throw new Error(`Notebook not found: ${notebookId}`);
      }
      const fonts = { fontFamily, codeFont };
      notebookFonts.set(notebookId, fonts);
      return fonts;
    },

    getPage: async (id) => {
      const page = pages.get(id);
      if (!page) {
        throw new Error(`Page not found: ${id}`);
      }
      return clonePageData(page);
    },

    savePage: async (payload) => {
      const page = pages.get(payload.id);
      if (!page) {
        throw new Error(`Page not found: ${payload.id}`);
      }
      if (page.rev !== payload.baseRev) {
        throw new Error(
          `Stale revision for page ${payload.id}: expected ${page.rev}, got ${payload.baseRev}`,
        );
      }

      const inkMap = new Map(page.inkWords.map((w) => [w.id, cloneInkWord(w)]));
      for (const id of payload.inkDeletes) {
        inkMap.delete(id);
      }
      for (const word of payload.inkUpserts) {
        inkMap.set(word.id, cloneInkWord(word));
      }

      const sketchMap = new Map(
        page.sketches.map((s) => [s.id, cloneSketch(s)]),
      );
      for (const id of payload.sketchDeletes) {
        sketchMap.delete(id);
      }
      for (const sketch of payload.sketchUpserts) {
        sketchMap.set(sketch.id, cloneSketch(sketch));
      }

      page.rev += 1;
      if (payload.title !== undefined) {
        page.title = payload.title;
      }
      page.docJson = payload.docJson;
      page.inkWords = [...inkMap.values()];
      page.sketches = [...sketchMap.values()];
      page.updatedAt = Date.now();
      syncPageLinks(page.id, page.docJson);
      return page.rev;
    },

    saveDraft: async (pageId, strokes) => {
      drafts.set(pageId, [...strokes]);
    },

    getDraft: async (pageId) => {
      const found = drafts.get(pageId);
      return found ? [...found] : null;
    },

    clearDraft: async (pageId) => {
      drafts.delete(pageId);
    },

    checkpoint: async (pageId, label) => {
      const page = pages.get(pageId);
      if (!page) {
        throw new Error(`Page not found: ${pageId}`);
      }
      const id = nextVersionId;
      nextVersionId += 1;
      const cleanLabel = label && label.trim().length > 0 ? label.trim() : null;
      const summary: PageVersionSummary = {
        id,
        pageId,
        rev: page.rev,
        label: cleanLabel,
        createdAt: Date.now(),
      };
      versions.set(id, {
        summary,
        snapshot: {
          title: page.title,
          docJson: page.docJson,
          inkWords: page.inkWords.map(cloneInkWord),
          sketches: page.sketches.map(cloneSketch),
        },
      });
      const autoEntries = [...versions.values()]
        .filter(
          (v) =>
            v.summary.pageId === pageId &&
            (v.summary.label === null ||
              v.summary.label === 'Auto checkpoint' ||
              v.summary.label === 'Periodic checkpoint'),
        )
        .sort(
          (a, b) =>
            b.summary.createdAt - a.summary.createdAt ||
            b.summary.id - a.summary.id,
        );
      for (const stale of autoEntries.slice(50)) {
        versions.delete(stale.summary.id);
      }
      return id;
    },

    listVersions: async (pageId) => {
      return [...versions.values()]
        .filter((v) => v.summary.pageId === pageId)
        .map((v) => ({ ...v.summary }))
        .sort((a, b) => b.createdAt - a.createdAt || b.id - a.id);
    },

    getVersionSnapshot: async (versionId) => {
      const version = versions.get(versionId);
      if (!version) {
        throw new Error(`Version not found: ${versionId}`);
      }
      return {
        id: version.summary.id,
        pageId: version.summary.pageId,
        rev: version.summary.rev,
        label: version.summary.label,
        createdAt: version.summary.createdAt,
        title: version.snapshot.title,
        docJson: version.snapshot.docJson,
        inkWordCount: version.snapshot.inkWords.length,
        sketchCount: version.snapshot.sketches.length,
      };
    },

    restoreVersion: async (versionId) => {
      const version = versions.get(versionId);
      if (!version) {
        throw new Error(`Version not found: ${versionId}`);
      }
      const page = pages.get(version.summary.pageId);
      if (!page) {
        throw new Error(`Page not found: ${version.summary.pageId}`);
      }
      page.title = version.snapshot.title;
      page.docJson = version.snapshot.docJson;
      page.inkWords = version.snapshot.inkWords.map(cloneInkWord);
      page.sketches = version.snapshot.sketches.map(cloneSketch);
      page.rev += 1;
      page.updatedAt = Date.now();
      syncPageLinks(page.id, page.docJson);
      return clonePageData(page);
    },

    getSettings: async () => Object.fromEntries(settings.entries()),

    setSetting: async (key, value) => {
      settings.set(key, value);
    },

    getDbStatus: async () => ({ ...dbStatus }),

    runBackupNow: async () => {
      const now = Date.now();
      const dateStr = new Date(now).toISOString().slice(0, 10);
      const backupPath = `C:\\LocalNotes\\backups\\sumi-${dateStr}.db`;
      backupSnapshot = {
        notebooks: [...notebooks.values()].map((n) => ({ ...n })),
        sections: [...sections.values()].map((s) => ({ ...s })),
        pages: [...pages.values()].map(clonePageData),
      };
      dbStatus = {
        ...dbStatus,
        lastBackupPath: backupPath,
        lastBackupAt: now,
        backupCount: Math.min(14, dbStatus.backupCount + 1),
      };
      return { ...dbStatus };
    },

    restoreLatestBackup: async () => {
      if (backupSnapshot) {
        notebooks.clear();
        for (const nb of backupSnapshot.notebooks) {
          notebooks.set(nb.id, { ...nb });
        }
        sections.clear();
        for (const sec of backupSnapshot.sections) {
          sections.set(sec.id, { ...sec });
        }
        pages.clear();
        pageLinks.clear();
        for (const page of backupSnapshot.pages) {
          const cloned = clonePageData(page);
          pages.set(page.id, cloned);
          syncPageLinks(page.id, cloned.docJson);
        }
      }
      dbStatus = {
        ...dbStatus,
        integrityOk: true,
      };
      return { ...dbStatus };
    },

    chooseDbFolder: async (folderPath) => {
      const normalized = folderPath.trim().replace(/[\\/]+$/, '');
      if (normalized.length === 0) {
        throw new Error('Database folder path cannot be empty');
      }
      dbStatus = {
        ...dbStatus,
        dbPath: `${normalized}\\sumi.db`,
      };
      return { ...dbStatus };
    },

    listTemplates: async () => {
      return [...templates.values()]
        .map((tpl) => ({ ...tpl }))
        .sort((a, b) => compareSortKeys(a.name, b.name));
    },

    upsertTemplate: async (id, name, docJson) => {
      const trimmedId = id.trim();
      if (trimmedId.length === 0) {
        throw new Error('Template id cannot be empty');
      }
      const trimmedName = name.trim();
      if (trimmedName.length === 0) {
        throw new Error('Template name cannot be empty');
      }
      const parsed = JSON.parse(docJson) as unknown;
      if (
        typeof parsed !== 'object' ||
        parsed === null ||
        (parsed as { type?: unknown }).type !== 'doc'
      ) {
        throw new Error(
          'Template docJson must be a JSON object with type "doc"',
        );
      }
      templates.set(trimmedId, {
        id: trimmedId,
        name: trimmedName,
        docJson,
      });
    },

    deleteTemplate: async (id) => {
      if (!templates.delete(id)) {
        throw new Error(`Template not found: ${id}`);
      }
    },

    search: async (query, calloutKind) => {
      const tokens = query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter((part) => part.length > 0);
      const normalizedCallout =
        calloutKind && calloutKind.trim().length > 0
          ? calloutKind.trim().toLowerCase()
          : null;
      if (tokens.length === 0 && normalizedCallout === null) {
        return [];
      }

      const firstToken = tokens[0] ?? '';
      const hits: SearchHit[] = [];

      for (const page of pages.values()) {
        if (page.deletedAt !== null) {
          continue;
        }
        const section = sections.get(page.sectionId);
        const notebook = section
          ? notebooks.get(section.notebookId)
          : undefined;
        const notebookName = notebook?.name ?? '';
        const sectionName = section?.name ?? '';
        const content = extractSearchableContent(page);

        if (normalizedCallout !== null) {
          const matchingCallout = content.callouts.find(
            (callout) =>
              callout.kind.toLowerCase() === normalizedCallout &&
              containsAllTokens(callout.text, tokens),
          );
          if (!matchingCallout) {
            continue;
          }
          hits.push({
            pageId: page.id,
            title: page.title,
            notebookName,
            sectionName,
            snippet: buildSearchSnippet(matchingCallout.text, firstToken),
            blockId:
              matchingCallout.blockId.length > 0
                ? matchingCallout.blockId
                : null,
            matchedField: 'callout',
          });
          continue;
        }

        let matchedField: SearchMatchField | null = null;
        let blockId: string | null = null;
        let snippetSource = '';

        if (containsAllTokens(page.title, tokens)) {
          matchedField = 'title';
          snippetSource = page.title;
        } else {
          const singleInk = content.inks.find((ink) =>
            containsAllTokens(ink.text, tokens),
          );
          const combinedInk = content.inks.map((ink) => ink.text).join(' ');
          if (singleInk) {
            matchedField = 'ink';
            blockId = singleInk.blockId;
            snippetSource = singleInk.text;
          } else if (
            combinedInk.length > 0 &&
            containsAllTokens(combinedInk, tokens)
          ) {
            matchedField = 'ink';
            blockId = content.inks[0]?.blockId ?? null;
            snippetSource = combinedInk;
          } else {
            const matchedCallout = content.callouts.find((callout) =>
              containsAllTokens(callout.text, tokens),
            );
            if (matchedCallout) {
              matchedField = 'callout';
              blockId =
                matchedCallout.blockId.length > 0
                  ? matchedCallout.blockId
                  : null;
              snippetSource = matchedCallout.text;
            } else {
              const matchedCode = content.codes.find((code) =>
                containsAllTokens(code.text, tokens),
              );
              if (matchedCode) {
                matchedField = 'code';
                blockId =
                  matchedCode.blockId.length > 0 ? matchedCode.blockId : null;
                snippetSource = matchedCode.text;
              } else {
                const matchedBody = content.bodies.find((body) =>
                  containsAllTokens(body.text, tokens),
                );
                const combinedBody = content.bodies
                  .map((body) => body.text)
                  .join(' ');
                if (matchedBody) {
                  matchedField = 'body';
                  blockId =
                    matchedBody.blockId.length > 0 ? matchedBody.blockId : null;
                  snippetSource = matchedBody.text;
                } else if (
                  combinedBody.length > 0 &&
                  containsAllTokens(combinedBody, tokens)
                ) {
                  matchedField = 'body';
                  blockId = content.bodies[0]?.blockId ?? null;
                  snippetSource = combinedBody;
                } else {
                  const fullText = [
                    page.title,
                    combinedInk,
                    ...content.callouts.map((c) => c.text),
                    ...content.codes.map((c) => c.text),
                    combinedBody,
                  ].join(' ');
                  if (containsAllTokens(fullText, tokens)) {
                    const inkMatch = content.inks.find((ink) =>
                      ink.text.toLowerCase().includes(firstToken),
                    );
                    if (inkMatch) {
                      matchedField = 'ink';
                      blockId = inkMatch.blockId;
                      snippetSource = inkMatch.text;
                    } else {
                      matchedField = 'body';
                      snippetSource =
                        combinedBody ||
                        content.callouts[0]?.text ||
                        content.codes[0]?.text ||
                        page.title;
                    }
                  }
                }
              }
            }
          }
        }

        if (matchedField !== null) {
          hits.push({
            pageId: page.id,
            title: page.title,
            notebookName,
            sectionName,
            snippet: buildSearchSnippet(snippetSource, firstToken),
            blockId,
            matchedField,
          });
        }
      }

      return hits;
    },

    listBacklinks: async (pageId) => {
      const result: BacklinkSummary[] = [];
      for (const [fromId, targets] of pageLinks.entries()) {
        if (fromId === pageId || !targets.has(pageId)) {
          continue;
        }
        const fromPage = pages.get(fromId);
        if (!fromPage || fromPage.deletedAt !== null) {
          continue;
        }
        const section = sections.get(fromPage.sectionId);
        const notebook = section
          ? notebooks.get(section.notebookId)
          : undefined;
        result.push({
          pageId: fromPage.id,
          title: fromPage.title,
          notebookName: notebook?.name ?? '',
          sectionName: section?.name ?? '',
        });
      }
      return result.sort((a, b) => a.title.localeCompare(b.title));
    },

    getRecognitionStatus: async () => {
      let pendingCount = 0;
      for (const page of pages.values()) {
        if (page.deletedAt !== null) {
          continue;
        }
        for (const word of page.inkWords) {
          if (word.recognizedText === null) {
            pendingCount += 1;
          }
        }
      }
      return {
        available: recognitionAvailable,
        pendingCount,
        message: recognitionMessage,
      };
    },

    triggerRecognitionNow: async (pageId) => {
      if (!recognitionAvailable || !mockRecognizer) {
        return 0;
      }
      let updatedCount = 0;
      for (const page of pages.values()) {
        if (page.deletedAt !== null) {
          continue;
        }
        if (pageId && page.id !== pageId) {
          continue;
        }
        for (const word of page.inkWords) {
          if (word.recognizedText === null) {
            const recognized = mockRecognizer(cloneInkWord(word));
            if (recognized !== null && recognized.trim().length > 0) {
              word.recognizedText = recognized.trim();
              updatedCount += 1;
            }
          }
        }
      }
      return updatedCount;
    },

    saveImage: async (pageId, mime, width, height, dataBase64) => {
      const page = pages.get(pageId);
      if (!page || page.deletedAt !== null) {
        throw new Error(`Page not found: ${pageId}`);
      }
      if (!MEMORY_IMAGE_MIMES.includes(mime)) {
        throw new Error(`unsupported image type: ${mime}`);
      }
      if (dataBase64.length * 0.75 > MAX_IMAGE_BYTES) {
        throw new Error('image is larger than 20 MB');
      }
      const id = ulid();
      images.set(id, {
        pageId,
        payload: { mime, width, height, dataBase64 },
      });
      return id;
    },

    getImage: async (id) => {
      const stored = images.get(id);
      if (!stored) {
        throw new Error(`Image not found: ${id}`);
      }
      return { ...stored.payload };
    },

    duplicatePage: async (id) => {
      const source = pages.get(id);
      if (!source || source.deletedAt !== null) {
        throw new Error(`Page not found: ${id}`);
      }
      const newId = ulid();
      let docJson = source.docJson;
      const remap = (oldId: string): string => {
        const fresh = ulid();
        docJson = docJson.split(oldId).join(fresh);
        return fresh;
      };
      const inkWords = source.inkWords.map((word) => ({
        ...cloneInkWord(word),
        id: remap(word.id),
        pageId: newId,
      }));
      const sketches = source.sketches.map((sketch) => ({
        ...cloneSketch(sketch),
        id: remap(sketch.id),
        pageId: newId,
      }));
      for (const [imageId, stored] of [...images.entries()]) {
        if (stored.pageId === id) {
          images.set(remap(imageId), { ...stored, pageId: newId });
        }
      }
      let sortKey = `${source.sortKey}V`;
      while (
        [...pages.values()].some(
          (page) =>
            page.sectionId === source.sectionId && page.sortKey === sortKey,
        )
      ) {
        sortKey += 'V';
      }
      const now = Date.now();
      pages.set(newId, {
        ...source,
        id: newId,
        title: `${source.title} (copy)`,
        sortKey,
        docJson,
        rev: 0,
        createdAt: now,
        updatedAt: now,
        inkWords,
        sketches,
      });
      syncPageLinks(newId, docJson);
      return newId;
    },

    listPageMeta: async () =>
      [...pageMeta.values()].map((meta) => ({ ...meta })),

    setPageStarred: async (id, starred) => {
      const page = pages.get(id);
      if (!page || page.deletedAt !== null) {
        throw new Error(`Page not found: ${id}`);
      }
      const current = pageMeta.get(id);
      pageMeta.set(id, { pageId: id, zoom: current?.zoom ?? null, starred });
    },

    setPageZoom: async (id, zoom) => {
      const page = pages.get(id);
      if (!page || page.deletedAt !== null) {
        throw new Error(`Page not found: ${id}`);
      }
      if (!Number.isFinite(zoom) || zoom < 0.5 || zoom > 2) {
        throw new Error('zoom must be between 0.5 and 2');
      }
      const current = pageMeta.get(id);
      pageMeta.set(id, {
        pageId: id,
        starred: current?.starred ?? false,
        zoom,
      });
    },
  };

  memoryAdapterControls.set(adapter, {
    setRecognizedText: (targetPageId, wordId, recognizedText) => {
      const page = pages.get(targetPageId);
      if (!page) {
        return false;
      }
      const word = page.inkWords.find((w) => w.id === wordId);
      if (!word) {
        return false;
      }
      word.recognizedText = recognizedText;
      return true;
    },
    setRecognitionStatus: (available, message) => {
      recognitionAvailable = available;
      recognitionMessage = message;
    },
    setRecognizer: (recognizer) => {
      mockRecognizer = recognizer;
    },
  });

  return adapter;
}

let customAdapter: IpcAdapter | null = null;
let defaultMemoryAdapter: IpcAdapter = createMemoryIpcAdapter();
const tauriAdapter = createTauriIpcAdapter();

function getAdapter(): IpcAdapter {
  if (customAdapter !== null) {
    return customAdapter;
  }
  return isTauriRuntime() ? tauriAdapter : defaultMemoryAdapter;
}

export function setIpcAdapter(adapter: IpcAdapter | null): void {
  customAdapter = adapter;
}

export function resetMemoryIpcAdapter(options?: MemoryAdapterOptions): void {
  customAdapter = null;
  defaultMemoryAdapter = createMemoryIpcAdapter(options);
}

export function getRuntimeInfo(): Promise<RuntimeInfo> {
  return getAdapter().getRuntimeInfo();
}

export function saveFixtureLine(
  fixture: FixtureLine,
): Promise<SaveFixtureResult> {
  return getAdapter().saveFixtureLine(fixture);
}

export function listTree(): Promise<TreeResponse> {
  return getAdapter().listTree();
}

export function createNotebook(
  name: string,
  options?: CreateNotebookOptions,
): Promise<string> {
  return getAdapter().createNotebook(name, options);
}

export function createSection(
  notebookId: string,
  name: string,
  options?: CreateSectionOptions,
): Promise<string> {
  return getAdapter().createSection(notebookId, name, options);
}

export function createPage(
  sectionId: string,
  title: string,
  template?: string | null,
  options?: CreatePageOptions,
): Promise<string> {
  return getAdapter().createPage(sectionId, title, template, options);
}

export function renameNode(
  kind: NodeKind,
  id: string,
  name: string,
): Promise<void> {
  return getAdapter().renameNode(kind, id, name);
}

export function moveNode(
  kind: NodeKind,
  id: string,
  newParentId: string | null,
  sortKey: string,
): Promise<void> {
  return getAdapter().moveNode(kind, id, newParentId, sortKey);
}

export function deleteNotebook(id: string): Promise<void> {
  return getAdapter().deleteNotebook(id);
}

export function deleteSection(id: string): Promise<void> {
  return getAdapter().deleteSection(id);
}

export function setNotebookRuleSpacing(
  id: string,
  ruleSpacing: number,
): Promise<void> {
  return getAdapter().setNotebookRuleSpacing(id, ruleSpacing);
}

export function trashPage(id: string): Promise<void> {
  return getAdapter().trashPage(id);
}

export function restorePage(id: string): Promise<void> {
  return getAdapter().restorePage(id);
}

export function listTrash(): Promise<TrashedPage[]> {
  return getAdapter().listTrash();
}

export function getNotebookFonts(notebookId: string): Promise<NotebookFonts> {
  return getAdapter().getNotebookFonts(notebookId);
}

export function setNotebookFonts(
  notebookId: string,
  fontFamily: string,
  codeFont: string,
): Promise<NotebookFonts> {
  return getAdapter().setNotebookFonts(notebookId, fontFamily, codeFont);
}

export function purgeTrash(id?: string): Promise<void> {
  return getAdapter().purgeTrash(id);
}

export function getPage(id: string): Promise<PageData> {
  return getAdapter().getPage(id);
}

export function savePage(payload: SavePagePayload): Promise<number> {
  return getAdapter().savePage(payload);
}

export function saveDraft(pageId: string, strokes: number[]): Promise<void> {
  return getAdapter().saveDraft(pageId, strokes);
}

export function getDraft(pageId: string): Promise<number[] | null> {
  return getAdapter().getDraft(pageId);
}

export function clearDraft(pageId: string): Promise<void> {
  return getAdapter().clearDraft(pageId);
}

export function checkpoint(
  pageId: string,
  label?: string | null,
): Promise<number> {
  return getAdapter().checkpoint(pageId, label);
}

export function listVersions(pageId: string): Promise<PageVersionSummary[]> {
  return getAdapter().listVersions(pageId);
}

export function getVersionSnapshot(
  versionId: number,
): Promise<PageVersionSnapshot> {
  return getAdapter().getVersionSnapshot(versionId);
}

export function restoreVersion(versionId: number): Promise<PageData> {
  return getAdapter().restoreVersion(versionId);
}

export function getSettings(): Promise<Record<string, string>> {
  return getAdapter().getSettings();
}

export function setSetting(key: string, value: string): Promise<void> {
  return getAdapter().setSetting(key, value);
}

export function getDbStatus(): Promise<DbStatus> {
  return getAdapter().getDbStatus();
}

export function runBackupNow(): Promise<DbStatus> {
  return getAdapter().runBackupNow();
}

export function restoreLatestBackup(): Promise<DbStatus> {
  return getAdapter().restoreLatestBackup();
}

export function chooseDbFolder(folderPath: string): Promise<DbStatus> {
  return getAdapter().chooseDbFolder(folderPath);
}

export function listTemplates(): Promise<TemplateRecord[]> {
  return getAdapter().listTemplates();
}

export function upsertTemplate(
  id: string,
  name: string,
  docJson: string,
): Promise<void> {
  return getAdapter().upsertTemplate(id, name, docJson);
}

export function deleteTemplate(id: string): Promise<void> {
  return getAdapter().deleteTemplate(id);
}

export function search(
  query: string,
  calloutKind?: string | null,
): Promise<SearchHit[]> {
  return getAdapter().search(query, calloutKind);
}

export function listBacklinks(pageId: string): Promise<BacklinkSummary[]> {
  return getAdapter().listBacklinks(pageId);
}

export function getRecognitionStatus(): Promise<RecognitionStatus> {
  return getAdapter().getRecognitionStatus();
}

export function triggerRecognitionNow(pageId?: string | null): Promise<number> {
  return getAdapter().triggerRecognitionNow(pageId);
}

export function saveImage(
  pageId: string,
  mime: string,
  width: number,
  height: number,
  dataBase64: string,
): Promise<string> {
  return getAdapter().saveImage(pageId, mime, width, height, dataBase64);
}

export function getImage(id: string): Promise<ImagePayload> {
  return getAdapter().getImage(id);
}

export function duplicatePage(id: string): Promise<string> {
  return getAdapter().duplicatePage(id);
}

export function listPageMeta(): Promise<PageMeta[]> {
  return getAdapter().listPageMeta();
}

export function setPageStarred(id: string, starred: boolean): Promise<void> {
  return getAdapter().setPageStarred(id, starred);
}

export function setPageZoom(id: string, zoom: number): Promise<void> {
  return getAdapter().setPageZoom(id, zoom);
}

export function setInMemoryRecognizedText(
  pageId: string,
  wordId: string,
  recognizedText: string | null,
): boolean {
  const controls =
    memoryAdapterControls.get(getAdapter()) ??
    memoryAdapterControls.get(defaultMemoryAdapter);
  return controls?.setRecognizedText(pageId, wordId, recognizedText) ?? false;
}

export function setInMemoryRecognitionStatus(
  available: boolean,
  message: string | null = null,
): void {
  const controls =
    memoryAdapterControls.get(getAdapter()) ??
    memoryAdapterControls.get(defaultMemoryAdapter);
  controls?.setRecognitionStatus(available, message);
}

export function setInMemoryRecognizer(
  recognizer: ((word: InkWordRecord) => string | null) | null,
): void {
  const controls =
    memoryAdapterControls.get(getAdapter()) ??
    memoryAdapterControls.get(defaultMemoryAdapter);
  controls?.setRecognizer(recognizer);
}
