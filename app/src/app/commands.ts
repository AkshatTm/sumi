import type { Editor } from '@tiptap/react';
import {
  deleteCurrentBlock,
  deleteLastWord,
  insertCallout,
  insertCodeBlockWithText,
  insertDivider,
  insertToggle,
  joinSelectedInkWords,
  moveCurrentBlock,
  setInkColor,
  setSizeLevel,
  stepSizeLevel,
} from '../editor/extensions/BlockActions';
import {
  detectCodeLanguage,
  parseVsCodeClipboardMode,
} from '../editor/languageDetect';
import { toggleTodo } from '../editor/nodes/todoActions';
import { PEN_COMMANDS } from '../input/penCommands';
import { getStripControl } from '../input/stripSurfaceBridge';
import { navigateBack, navigateForward } from '../navigation/navigate';
import {
  applyPageWidthZoom,
  duplicatePageAndOpen,
  toggleStarForActivePage,
  toggleStarredFilter,
  usePageActionsStore,
} from '../page/pageActions';
import { type RuleStyle, useLayoutStore } from '../panes/layoutStore';
import { getEffectiveShortcut } from '../settings/keymapStore';
import { useEditorUiStore } from '../stores/editorUiStore';
import { useInkStore } from '../stores/inkStore';
import { useModeStore } from '../stores/modeStore';
import { usePageStore } from '../stores/pageStore';
import { useScreensStore } from '../stores/screensStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useTreeStore } from '../stores/treeStore';
import defaultKeymapJson from './keymap.default.json';

export type CommandCategory =
  | 'Navigation'
  | 'View'
  | 'Edit'
  | 'Size Levels'
  | 'Ink'
  | 'Blocks'
  | 'Page'
  | 'Modes';

export const COMMAND_CATEGORIES: readonly CommandCategory[] = [
  'Navigation',
  'View',
  'Edit',
  'Size Levels',
  'Ink',
  'Blocks',
  'Page',
  'Modes',
];

export interface CommandContext {
  editor: Editor | null;
  overlayOpen: boolean;
  openPalette: () => void;
  closePalette: () => void;
  openQuickSwitcher: () => void;
  openSearchModal: () => void;
  openFindOnPage: () => void;
  openTocModal: () => void;
  openPageLinkModal: () => void;
  openHistoryModal: () => void;
  openSettings?: (() => void) | undefined;
  openTrash?: (() => void) | undefined;
  openExport?: (() => void) | undefined;
  openTemplatePicker: () => void;
  createNewPage: () => Promise<void>;
  navigatePage: (delta: -1 | 1) => Promise<void>;
  pasteCodeFromClipboard: () => Promise<void>;
}

export interface CommandDefinition {
  id: string;
  title: string;
  category: CommandCategory;
  shortcut: string;
  keywords?: readonly string[] | undefined;
  when?: ((ctx: CommandContext) => boolean) | undefined;
  run: (ctx: CommandContext) => void | Promise<void>;
}

export const DEFAULT_KEYMAP: Readonly<Record<string, string>> =
  defaultKeymapJson;

function shortcutFor(id: string): string {
  return DEFAULT_KEYMAP[id] ?? '';
}

function isStandaloneFormInput(target: Element | null): boolean {
  if (!target) {
    return false;
  }
  if (target.closest('.ProseMirror, .cm-editor') !== null) {
    return false;
  }
  if (target.hasAttribute('data-sumi-toggle-summary')) {
    return false;
  }
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function canEditBlocks(ctx: CommandContext): boolean {
  return !ctx.overlayOpen && ctx.editor !== null;
}

function canRunEditorHistory(ctx: CommandContext): boolean {
  if (ctx.overlayOpen || ctx.editor === null) {
    return false;
  }
  const active =
    typeof document !== 'undefined' ? document.activeElement : null;
  return !isStandaloneFormInput(active);
}

function canDeleteLastWord(ctx: CommandContext): boolean {
  if (!canRunEditorHistory(ctx)) {
    return false;
  }
  const active =
    typeof document !== 'undefined' ? document.activeElement : null;
  if (active && active.closest('.cm-editor') !== null) {
    return false;
  }
  return true;
}

async function readBlobText(blob: Blob): Promise<string> {
  if (typeof blob.text === 'function') {
    return blob.text();
  }
  if (typeof FileReader !== 'undefined') {
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () =>
        resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob);
    });
  }
  return new Response(blob).text();
}

export async function readClipboardForCode(): Promise<{
  text: string;
  vscodeHint: string | null;
}> {
  let text = '';
  let rawVsCodeData: string | null = null;

  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    if (typeof navigator.clipboard.read === 'function') {
      try {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          for (const mime of ['vscode-editor-data', 'web vscode-editor-data']) {
            if (item.types.includes(mime)) {
              const blob = await item.getType(mime);
              rawVsCodeData = await readBlobText(blob);
              break;
            }
          }
          if (item.types.includes('text/plain')) {
            const blob = await item.getType('text/plain');
            text = await readBlobText(blob);
          }
        }
      } catch {
        rawVsCodeData = null;
      }
    }

    if (
      text.length === 0 &&
      typeof navigator.clipboard.readText === 'function'
    ) {
      try {
        text = await navigator.clipboard.readText();
      } catch {
        text = '';
      }
    }
  }

  return {
    text,
    vscodeHint: parseVsCodeClipboardMode(rawVsCodeData),
  };
}

export async function pasteCodeIntoEditor(editor: Editor): Promise<boolean> {
  const { text, vscodeHint } = await readClipboardForCode();
  const activePage = usePageStore.getState().activePage;
  const notebooks = useTreeStore.getState().notebooks;
  const notebook = activePage
    ? notebooks.find((nb) =>
        nb.sections.some((sec) => sec.id === activePage.sectionId),
      )
    : undefined;
  const fallbackLang = notebook?.defaultCodeLang ?? 'cpp';
  const language = detectCodeLanguage(text, vscodeHint, fallbackLang);
  return insertCodeBlockWithText(editor, text, language);
}

function ruleStyleCommand(style: RuleStyle, title: string): CommandDefinition {
  const id = `page.rule${style.charAt(0).toUpperCase()}${style.slice(1)}`;
  return {
    id,
    title,
    category: 'Page',
    shortcut: shortcutFor(id),
    keywords: ['rule', 'lines', 'ruled', 'paper', 'grid'],
    when: () => usePageStore.getState().activePage !== null,
    run: () => {
      const pageId = usePageStore.getState().activePage?.id;
      return pageId
        ? useLayoutStore.getState().setPageRule(pageId, style)
        : undefined;
    },
  };
}

const RULE_STYLE_COMMANDS: readonly CommandDefinition[] = [
  ruleStyleCommand('wide', 'Rule Style: Wide'),
  ruleStyleCommand('college', 'Rule Style: College'),
  ruleStyleCommand('grid', 'Rule Style: Grid'),
  ruleStyleCommand('none', 'Rule Style: None'),
];

const BASE_COMMANDS: readonly CommandDefinition[] = [
  {
    id: 'nav.newPage',
    title: 'New Page',
    category: 'Navigation',
    shortcut: shortcutFor('nav.newPage'),
    keywords: ['create', 'page'],
    run: (ctx) => ctx.createNewPage(),
  },
  {
    id: 'nav.back',
    title: 'Back',
    category: 'Navigation',
    shortcut: shortcutFor('nav.back'),
    keywords: ['history', 'previous', 'page'],
    when: (ctx) => !ctx.overlayOpen,
    run: () => navigateBack(),
  },
  {
    id: 'nav.forward',
    title: 'Forward',
    category: 'Navigation',
    shortcut: shortcutFor('nav.forward'),
    keywords: ['history', 'next', 'page'],
    when: (ctx) => !ctx.overlayOpen,
    run: () => navigateForward(),
  },
  {
    id: 'nav.nextPage',
    title: 'Next Page',
    category: 'Navigation',
    shortcut: shortcutFor('nav.nextPage'),
    keywords: ['tab', 'forward'],
    run: (ctx) => ctx.navigatePage(1),
  },
  {
    id: 'nav.prevPage',
    title: 'Previous Page',
    category: 'Navigation',
    shortcut: shortcutFor('nav.prevPage'),
    keywords: ['tab', 'back'],
    run: (ctx) => ctx.navigatePage(-1),
  },
  {
    id: 'nav.palette',
    title: 'Command Palette',
    category: 'Navigation',
    shortcut: shortcutFor('nav.palette'),
    keywords: ['commands', 'search'],
    run: (ctx) => ctx.openPalette(),
  },
  {
    id: 'nav.quickSwitcher',
    title: 'Quick Switcher',
    category: 'Navigation',
    shortcut: shortcutFor('nav.quickSwitcher'),
    keywords: ['page', 'jump', 'switch'],
    run: (ctx) => ctx.openQuickSwitcher(),
  },
  {
    id: 'nav.findOnPage',
    title: 'Find on Page',
    category: 'Navigation',
    shortcut: shortcutFor('nav.findOnPage'),
    keywords: ['find', 'search', 'page'],
    when: () => usePageStore.getState().activePage !== null,
    run: (ctx) => ctx.openFindOnPage(),
  },
  {
    id: 'nav.searchAll',
    title: 'Search All Notebooks',
    category: 'Navigation',
    shortcut: shortcutFor('nav.searchAll'),
    keywords: ['search', 'notebooks', 'callout', 'handwriting', 'ink'],
    run: (ctx) => ctx.openSearchModal(),
  },
  {
    id: 'nav.toc',
    title: 'Table of Contents',
    category: 'Navigation',
    shortcut: shortcutFor('nav.toc'),
    keywords: ['toc', 'headings', 'outline', 'jump'],
    when: () => usePageStore.getState().activePage !== null,
    run: (ctx) => ctx.openTocModal(),
  },
  {
    id: 'nav.insertPageLink',
    title: 'Insert Page Link',
    category: 'Navigation',
    shortcut: shortcutFor('nav.insertPageLink'),
    keywords: ['link', 'backlink', 'page', 'reference'],
    when: (ctx) =>
      ctx.editor !== null && usePageStore.getState().activePage !== null,
    run: (ctx) => ctx.openPageLinkModal(),
  },
  {
    id: 'help.welcome',
    title: 'Show Welcome Tour',
    category: 'Navigation',
    shortcut: shortcutFor('help.welcome'),
    keywords: ['welcome', 'tour', 'onboarding', 'help', 'getting started'],
    run: () => useScreensStore.getState().show('welcome'),
  },
  {
    id: 'settings.open',
    title: 'Settings',
    category: 'Navigation',
    shortcut: shortcutFor('settings.open'),
    keywords: ['preferences', 'keyboard', 'rebind', 'shortcuts', 'calibration'],
    run: (ctx) => ctx.openSettings?.(),
  },
  {
    id: 'view.toggleSidebar',
    title: 'Toggle Sidebar',
    category: 'View',
    shortcut: shortcutFor('view.toggleSidebar'),
    run: () => useModeStore.getState().toggleSidebar(),
  },
  {
    id: 'view.togglePageList',
    title: 'Toggle Page List',
    category: 'View',
    shortcut: shortcutFor('view.togglePageList'),
    keywords: ['pages', 'pane'],
    run: () => useLayoutStore.getState().togglePageList(),
  },
  {
    id: 'view.fullPage',
    title: 'Toggle Full Page View',
    category: 'View',
    shortcut: shortcutFor('view.fullPage'),
    keywords: ['zen', 'focus'],
    run: () => useModeStore.getState().toggleFullPage(),
  },
  {
    id: 'view.zoomIn',
    title: 'Zoom In',
    category: 'View',
    shortcut: shortcutFor('view.zoomIn'),
    run: () => usePageStore.getState().zoomIn(),
  },
  {
    id: 'view.zoomOut',
    title: 'Zoom Out',
    category: 'View',
    shortcut: shortcutFor('view.zoomOut'),
    run: () => usePageStore.getState().zoomOut(),
  },
  {
    id: 'view.zoomReset',
    title: 'Reset Zoom',
    category: 'View',
    shortcut: shortcutFor('view.zoomReset'),
    run: () => usePageStore.getState().zoomReset(),
  },
  {
    id: 'view.zoom100',
    title: 'Zoom 100%',
    category: 'View',
    shortcut: shortcutFor('view.zoom100'),
    keywords: ['zoom', 'actual size'],
    when: () => usePageStore.getState().activePage !== null,
    run: () => usePageStore.getState().setZoom(1),
  },
  {
    id: 'view.zoomPageWidth',
    title: 'Zoom to Page Width',
    category: 'View',
    shortcut: shortcutFor('view.zoomPageWidth'),
    keywords: ['zoom', 'fit', 'width'],
    when: () => usePageStore.getState().activePage !== null,
    run: () => applyPageWidthZoom(),
  },
  {
    id: 'view.perfOverlay',
    title: 'Toggle Performance Overlay',
    category: 'View',
    shortcut: shortcutFor('view.perfOverlay'),
    keywords: ['fps', 'latency'],
    run: () => useModeStore.getState().togglePerfOverlay(),
  },
  {
    id: 'edit.undo',
    title: 'Undo',
    category: 'Edit',
    shortcut: shortcutFor('edit.undo'),
    when: canRunEditorHistory,
    run: (ctx) => {
      ctx.editor?.commands.undo();
    },
  },
  {
    id: 'edit.redo',
    title: 'Redo',
    category: 'Edit',
    shortcut: shortcutFor('edit.redo'),
    when: canRunEditorHistory,
    run: (ctx) => {
      ctx.editor?.commands.redo();
    },
  },
  {
    id: 'size.small',
    title: 'Size Level: Small',
    category: 'Size Levels',
    shortcut: shortcutFor('size.small'),
    when: (ctx) => !ctx.overlayOpen,
    run: (ctx) => {
      setSizeLevel(ctx.editor, 0);
    },
  },
  {
    id: 'size.body',
    title: 'Size Level: Body',
    category: 'Size Levels',
    shortcut: shortcutFor('size.body'),
    when: (ctx) => !ctx.overlayOpen,
    run: (ctx) => {
      setSizeLevel(ctx.editor, 1);
    },
  },
  {
    id: 'size.subHeading',
    title: 'Size Level: Sub-heading',
    category: 'Size Levels',
    shortcut: shortcutFor('size.subHeading'),
    when: (ctx) => !ctx.overlayOpen,
    run: (ctx) => {
      setSizeLevel(ctx.editor, 2);
    },
  },
  {
    id: 'size.heading',
    title: 'Size Level: Heading',
    category: 'Size Levels',
    shortcut: shortcutFor('size.heading'),
    when: (ctx) => !ctx.overlayOpen,
    run: (ctx) => {
      setSizeLevel(ctx.editor, 3);
    },
  },
  {
    id: 'size.up',
    title: 'Size Level Up',
    category: 'Size Levels',
    shortcut: shortcutFor('size.up'),
    when: (ctx) => !ctx.overlayOpen,
    run: (ctx) => {
      stepSizeLevel(ctx.editor, 1);
    },
  },
  {
    id: 'size.down',
    title: 'Size Level Down',
    category: 'Size Levels',
    shortcut: shortcutFor('size.down'),
    when: (ctx) => !ctx.overlayOpen,
    run: (ctx) => {
      stepSizeLevel(ctx.editor, -1);
    },
  },
  {
    id: 'ink.colorWhite',
    title: 'Pen',
    category: 'Ink',
    shortcut: shortcutFor('ink.colorWhite'),
    keywords: ['pen', 'color', 'white'],
    when: (ctx) => !ctx.overlayOpen,
    run: (ctx) => {
      setInkColor(ctx.editor, 0);
    },
  },
  {
    id: 'ink.colorRed',
    title: 'Red pen',
    category: 'Ink',
    shortcut: shortcutFor('ink.colorRed'),
    keywords: ['color', 'red', 'mistake'],
    when: (ctx) => !ctx.overlayOpen,
    run: (ctx) => {
      setInkColor(ctx.editor, 2);
    },
  },
  {
    id: 'ink.colorHighlight',
    title: 'Highlighter',
    category: 'Ink',
    shortcut: shortcutFor('ink.colorHighlight'),
    keywords: ['color', 'highlight', 'yellow'],
    when: (ctx) => !ctx.overlayOpen,
    run: (ctx) => {
      setInkColor(ctx.editor, 3);
    },
  },
  {
    id: 'ink.joinWords',
    title: 'Join Selected Ink Words',
    category: 'Ink',
    shortcut: shortcutFor('ink.joinWords'),
    keywords: ['merge', 'join', 'words'],
    when: canEditBlocks,
    run: (ctx) => {
      if (ctx.editor) {
        return joinSelectedInkWords(ctx.editor).then(() => undefined);
      }
      return undefined;
    },
  },
  {
    id: 'ink.deleteLastWord',
    title: 'Delete Last Word',
    category: 'Ink',
    shortcut: shortcutFor('ink.deleteLastWord'),
    keywords: ['backspace', 'delete', 'word'],
    when: canDeleteLastWord,
    run: (ctx) => {
      if (ctx.editor) {
        deleteLastWord(ctx.editor);
      }
    },
  },
  {
    id: 'strip.clear',
    title: 'Clear Writing Strip',
    category: 'Ink',
    shortcut: shortcutFor('strip.clear'),
    keywords: ['clear', 'strip', 'escape'],
    when: (ctx) =>
      !ctx.overlayOpen &&
      !useEditorUiStore.getState().findBarOpen &&
      (getStripControl()?.hasStrokes() ?? false),
    run: () => {
      getStripControl()?.clear();
    },
  },
  {
    id: 'strip.calibrate',
    title: 'Calibrate Handwriting',
    category: 'Ink',
    shortcut: shortcutFor('strip.calibrate'),
    keywords: ['calibrate', 'handwriting', 'x-height', 'slant'],
    run: () => useSettingsStore.getState().setCalibrationModalOpen(true),
  },
  {
    id: 'block.pasteCode',
    title: 'Paste Code Block',
    category: 'Blocks',
    shortcut: shortcutFor('block.pasteCode'),
    keywords: ['vscode', 'snippet'],
    when: canEditBlocks,
    run: (ctx) => ctx.pasteCodeFromClipboard(),
  },
  {
    id: 'block.calloutKey',
    title: 'Insert Callout: Key idea',
    category: 'Blocks',
    shortcut: shortcutFor('block.calloutKey'),
    when: canEditBlocks,
    run: (ctx) => {
      if (ctx.editor) {
        insertCallout(ctx.editor, 'key');
      }
    },
  },
  {
    id: 'block.calloutComplexity',
    title: 'Insert Callout: Complexity',
    category: 'Blocks',
    shortcut: shortcutFor('block.calloutComplexity'),
    when: canEditBlocks,
    run: (ctx) => {
      if (ctx.editor) {
        insertCallout(ctx.editor, 'complexity');
      }
    },
  },
  {
    id: 'block.calloutEdge',
    title: 'Insert Callout: Edge case',
    category: 'Blocks',
    shortcut: shortcutFor('block.calloutEdge'),
    when: canEditBlocks,
    run: (ctx) => {
      if (ctx.editor) {
        insertCallout(ctx.editor, 'edge');
      }
    },
  },
  {
    id: 'block.calloutMistake',
    title: 'Insert Callout: Mistake',
    category: 'Blocks',
    shortcut: shortcutFor('block.calloutMistake'),
    when: canEditBlocks,
    run: (ctx) => {
      if (ctx.editor) {
        insertCallout(ctx.editor, 'mistake');
      }
    },
  },
  {
    id: 'block.calloutNote',
    title: 'Insert Callout: Note',
    category: 'Blocks',
    shortcut: shortcutFor('block.calloutNote'),
    when: canEditBlocks,
    run: (ctx) => {
      if (ctx.editor) {
        insertCallout(ctx.editor, 'note');
      }
    },
  },
  {
    id: 'block.toggle',
    title: 'Insert Toggle Block',
    category: 'Blocks',
    shortcut: shortcutFor('block.toggle'),
    when: canEditBlocks,
    run: (ctx) => {
      if (ctx.editor) {
        insertToggle(ctx.editor);
      }
    },
  },
  {
    id: 'block.divider',
    title: 'Insert Divider',
    category: 'Blocks',
    shortcut: shortcutFor('block.divider'),
    when: canEditBlocks,
    run: (ctx) => {
      if (ctx.editor) {
        insertDivider(ctx.editor);
      }
    },
  },
  {
    id: 'block.todoToggle',
    title: 'Toggle To-do',
    category: 'Blocks',
    shortcut: shortcutFor('block.todoToggle'),
    keywords: ['checklist', 'checkbox', 'task', 'done'],
    when: canEditBlocks,
    run: (ctx) => {
      if (ctx.editor) {
        toggleTodo(ctx.editor);
      }
    },
  },
  {
    id: 'block.moveUp',
    title: 'Move Block Up',
    category: 'Blocks',
    shortcut: shortcutFor('block.moveUp'),
    when: canEditBlocks,
    run: (ctx) => {
      if (ctx.editor) {
        moveCurrentBlock(ctx.editor, 'up');
      }
    },
  },
  {
    id: 'block.moveDown',
    title: 'Move Block Down',
    category: 'Blocks',
    shortcut: shortcutFor('block.moveDown'),
    when: canEditBlocks,
    run: (ctx) => {
      if (ctx.editor) {
        moveCurrentBlock(ctx.editor, 'down');
      }
    },
  },
  {
    id: 'block.delete',
    title: 'Delete Current Block',
    category: 'Blocks',
    shortcut: shortcutFor('block.delete'),
    when: canEditBlocks,
    run: (ctx) => {
      if (ctx.editor) {
        deleteCurrentBlock(ctx.editor);
      }
    },
  },
  ...RULE_STYLE_COMMANDS,
  {
    id: 'page.newFromTemplate',
    title: 'New Page from Template',
    category: 'Page',
    shortcut: shortcutFor('page.newFromTemplate'),
    keywords: ['template', 'algorithm', 'rust', 'system design'],
    run: (ctx) => ctx.openTemplatePicker(),
  },
  {
    id: 'page.duplicate',
    title: 'Duplicate Page',
    category: 'Page',
    shortcut: shortcutFor('page.duplicate'),
    keywords: ['copy', 'clone'],
    when: (ctx) =>
      !ctx.overlayOpen && usePageStore.getState().activePage !== null,
    run: async () => {
      const pageId = usePageStore.getState().activePage?.id;
      if (pageId !== undefined) {
        await duplicatePageAndOpen(pageId);
      }
    },
  },
  {
    id: 'page.move',
    title: 'Move Page to Section',
    category: 'Page',
    shortcut: shortcutFor('page.move'),
    keywords: ['section', 'relocate'],
    when: (ctx) =>
      !ctx.overlayOpen && usePageStore.getState().activePage !== null,
    run: () => {
      const pageId = usePageStore.getState().activePage?.id;
      if (pageId !== undefined) {
        usePageActionsStore.getState().openMovePicker(pageId);
      }
    },
  },
  {
    id: 'page.star',
    title: 'Star or Unstar Page',
    category: 'Page',
    shortcut: shortcutFor('page.star'),
    keywords: ['favorite', 'revise later', 'bookmark'],
    when: (ctx) =>
      !ctx.overlayOpen && usePageStore.getState().activePage !== null,
    run: () => toggleStarForActivePage(),
  },
  {
    id: 'page.starredFilter',
    title: 'Show Starred Pages Only',
    category: 'Page',
    shortcut: shortcutFor('page.starredFilter'),
    keywords: ['favorite', 'revise later', 'filter'],
    run: () => toggleStarredFilter(),
  },
  {
    id: 'page.checkpoint',
    title: 'Create Checkpoint',
    category: 'Page',
    shortcut: shortcutFor('page.checkpoint'),
    keywords: ['save', 'version'],
    run: () => usePageStore.getState().createCheckpoint(),
  },
  {
    id: 'page.history',
    title: 'Version History',
    category: 'Page',
    shortcut: shortcutFor('page.history'),
    keywords: ['versions', 'history', 'restore', 'checkpoint'],
    when: () => usePageStore.getState().activePage !== null,
    run: (ctx) => ctx.openHistoryModal(),
  },
  {
    id: 'notebook.settings',
    title: 'Notebook Settings: Fonts',
    category: 'Page',
    shortcut: shortcutFor('notebook.settings'),
    keywords: ['font', 'typeface', 'notebook', 'code font'],
    run: () => useScreensStore.getState().show('notebookSettings'),
  },
  {
    id: 'page.trash',
    title: 'Open Trash',
    category: 'Page',
    shortcut: shortcutFor('page.trash'),
    keywords: ['deleted', 'restore', 'trash', 'bin'],
    run: (ctx) => ctx.openTrash?.(),
  },
  {
    id: 'page.export',
    title: 'Export Page or Notebook',
    category: 'Page',
    shortcut: shortcutFor('page.export'),
    keywords: ['export', 'markdown', 'pdf', 'obsidian', 'svg'],
    run: (ctx) => ctx.openExport?.(),
  },
  {
    id: 'mode.toggleDraw',
    title: 'Toggle Free-draw Mode',
    category: 'Modes',
    shortcut: shortcutFor('mode.toggleDraw'),
    run: () => {
      if (useModeStore.getState().mode === 'draw') {
        useInkStore.getState().setLassoedSketchSelection(null);
      }
      useModeStore.getState().toggleDrawMode();
    },
  },
  {
    id: 'mode.toggleErase',
    title: 'Toggle Eraser Mode',
    category: 'Modes',
    shortcut: shortcutFor('mode.toggleErase'),
    run: () => useModeStore.getState().toggleEraseMode(),
  },
];

function withLiveShortcut(command: CommandDefinition): CommandDefinition {
  return Object.defineProperty({ ...command }, 'shortcut', {
    get: () => getEffectiveShortcut(command.id),
    enumerable: true,
  });
}

export const COMMAND_REGISTRY: readonly CommandDefinition[] = [
  ...BASE_COMMANDS,
  ...PEN_COMMANDS,
].map(withLiveShortcut);

const COMMAND_MAP = new Map<string, CommandDefinition>(
  COMMAND_REGISTRY.map((command) => [command.id, command]),
);

export function getCommandById(id: string): CommandDefinition | undefined {
  return COMMAND_MAP.get(id);
}

export function canExecuteCommand(id: string, ctx: CommandContext): boolean {
  const command = COMMAND_MAP.get(id);
  if (!command) {
    return false;
  }
  return command.when ? command.when(ctx) : true;
}

export function executeCommand(id: string, ctx: CommandContext): boolean {
  const command = COMMAND_MAP.get(id);
  if (!command) {
    return false;
  }
  if (command.when && !command.when(ctx)) {
    return false;
  }
  void command.run(ctx);
  return true;
}
