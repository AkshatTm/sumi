import { invoke } from '@tauri-apps/api/core';
import { generateKeyBetween } from 'fractional-indexing';
import { ulid } from 'ulid';
import type {
  DbStatus,
  FixtureLine,
  InkWordRecord,
  NodeKind,
  NotebookNode,
  PageData,
  PageSummary,
  PageVersionSummary,
  RuntimeInfo,
  SavePagePayload,
  SectionNode,
  SketchRecord,
  TemplateRecord,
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
  purgeTrash: (id?: string) => Promise<void>;
  getPage: (id: string) => Promise<PageData>;
  savePage: (payload: SavePagePayload) => Promise<number>;
  saveDraft: (pageId: string, strokes: number[]) => Promise<void>;
  getDraft: (pageId: string) => Promise<number[] | null>;
  clearDraft: (pageId: string) => Promise<void>;
  checkpoint: (pageId: string, label?: string | null) => Promise<number>;
  listVersions: (pageId: string) => Promise<PageVersionSummary[]>;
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

export function createMemoryIpcAdapter(
  options: MemoryAdapterOptions = {},
): IpcAdapter {
  const notebooks = new Map<string, StoredNotebook>();
  const sections = new Map<string, StoredSection>();
  const pages = new Map<string, PageData>();
  const drafts = new Map<string, number[]>();
  const versions = new Map<number, StoredVersion>();
  const settings = new Map<string, string>();
  const templates = new Map<string, TemplateRecord>();
  for (const tpl of DEFAULT_TEMPLATES) {
    templates.set(tpl.id, { ...tpl });
  }
  let nextVersionId = 1;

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
  }

  return {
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

    purgeTrash: async (id) => {
      if (id !== undefined) {
        const page = pages.get(id);
        if (page && page.deletedAt !== null) {
          pages.delete(id);
          drafts.delete(id);
        }
        return;
      }
      for (const [pageId, page] of [...pages.entries()]) {
        if (page.deletedAt !== null) {
          pages.delete(pageId);
          drafts.delete(pageId);
        }
      }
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
      const summary: PageVersionSummary = {
        id,
        pageId,
        rev: page.rev,
        label: label ?? null,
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
      return id;
    },

    listVersions: async (pageId) => {
      return [...versions.values()]
        .filter((v) => v.summary.pageId === pageId)
        .map((v) => ({ ...v.summary }))
        .sort((a, b) => b.createdAt - a.createdAt || b.id - a.id);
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
        for (const page of backupSnapshot.pages) {
          pages.set(page.id, clonePageData(page));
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
  };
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
