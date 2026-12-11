import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import { createElement } from 'react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { App } from '../src/App';
import {
  COMMAND_REGISTRY,
  type CommandContext,
  executeCommand,
} from '../src/app/commands';
import keymapJson from '../src/app/keymap.default.json';
import {
  insertImageBlob,
  MAX_IMAGE_BYTES,
} from '../src/editor/nodes/imageActions';
import { SumiEditor } from '../src/editor/SumiEditor';
import {
  createEmptyDocJson,
  createMemoryIpcAdapter,
  getImage,
  listPageMeta,
  resetMemoryIpcAdapter,
  setIpcAdapter,
} from '../src/ipc/client';
import {
  hasLiveEntry,
  RECENT_PAGE_LIMIT,
  useHistoryStore,
} from '../src/navigation/historyStore';
import { navigateBack, navigateForward } from '../src/navigation/navigate';
import { useEmptyStateStore } from '../src/page/emptyStateStore';
import { pageWidthZoom } from '../src/page/pageActions';
import { SAVED_VISIBLE_MS, useSavedStore } from '../src/page/savedStore';
import { usePageMetaStore } from '../src/stores/pageMetaStore';
import { usePageStore } from '../src/stores/pageStore';
import { useTreeStore } from '../src/stores/treeStore';

const alwaysLive = () => true;

beforeAll(() => {
  const zeroRect = {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    toJSON: () => ({}),
  };
  const emptyRects = {
    length: 0,
    item: () => null,
    [Symbol.iterator]: function* () {},
  } as unknown as DOMRectList;
  Range.prototype.getClientRects = () => emptyRects;
  Range.prototype.getBoundingClientRect = () => zeroRect as DOMRect;
});

function commandContext(editor: Editor | null): CommandContext {
  return {
    editor,
    overlayOpen: false,
    openPalette: () => undefined,
    closePalette: () => undefined,
    openQuickSwitcher: () => undefined,
    openSearchModal: () => undefined,
    openFindOnPage: () => undefined,
    openTocModal: () => undefined,
    openPageLinkModal: () => undefined,
    openHistoryModal: () => undefined,
    openTemplatePicker: () => undefined,
    createNewPage: async () => undefined,
    navigatePage: async () => undefined,
    pasteCodeFromClipboard: async () => undefined,
  };
}

beforeEach(() => {
  resetMemoryIpcAdapter();
  useHistoryStore.getState().reset();
  usePageMetaStore.getState().reset();
  useEmptyStateStore.getState().reset();
  useSavedStore.getState().hide();
  usePageStore.getState().reset();
  useTreeStore.getState().reset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('keymap for the quality-of-life commands', () => {
  it('has no duplicate chords and every new command is registered', () => {
    const chords = Object.values(keymapJson).map((chord) =>
      chord.toLowerCase(),
    );
    expect(new Set(chords).size).toBe(chords.length);
    const ids = new Set(COMMAND_REGISTRY.map((command) => command.id));
    for (const id of [
      'nav.back',
      'nav.forward',
      'page.duplicate',
      'page.move',
      'page.star',
      'page.starredFilter',
      'block.todoToggle',
      'view.zoom100',
      'view.zoomPageWidth',
    ]) {
      expect(ids.has(id)).toBe(true);
      expect(keymapJson[id as keyof typeof keymapJson]).not.toBe('');
    }
  });
});

describe('navigation history (UX-05)', () => {
  it('goes back and forward through visited pages', () => {
    const history = useHistoryStore.getState();
    history.visit('a');
    history.visit('b');
    history.visit('c');
    expect(useHistoryStore.getState().stepBack(alwaysLive)).toBe('b');
    expect(useHistoryStore.getState().stepBack(alwaysLive)).toBe('a');
    expect(useHistoryStore.getState().stepBack(alwaysLive)).toBeNull();
    expect(useHistoryStore.getState().stepForward(alwaysLive)).toBe('b');
    expect(useHistoryStore.getState().stepForward(alwaysLive)).toBe('c');
    expect(useHistoryStore.getState().stepForward(alwaysLive)).toBeNull();
  });

  it('clears forward history when a new page is opened and skips duplicates', () => {
    const history = useHistoryStore.getState();
    history.visit('a');
    history.visit('a');
    history.visit('b');
    history.stepBack(alwaysLive);
    expect(useHistoryStore.getState().forward).toEqual(['b']);
    history.visit('c');
    expect(useHistoryStore.getState().forward).toEqual([]);
    expect(useHistoryStore.getState().back).toEqual(['a']);
  });

  it('drops pages that are no longer live', () => {
    const history = useHistoryStore.getState();
    history.visit('a');
    history.visit('b');
    history.visit('c');
    const live = (id: string) => id !== 'b';
    expect(hasLiveEntry(useHistoryStore.getState().back, live)).toBe(true);
    expect(useHistoryStore.getState().stepBack(live)).toBe('a');
    expect(useHistoryStore.getState().stepBack(live)).toBeNull();
  });

  it('keeps the ten most recent pages, most recent first', () => {
    const history = useHistoryStore.getState();
    for (let index = 0; index < 14; index += 1) {
      history.visit(`p${index}`);
    }
    history.visit('p5');
    const recent = useHistoryStore.getState().recent;
    expect(recent).toHaveLength(RECENT_PAGE_LIMIT);
    expect(recent[0]).toBe('p5');
    expect(recent[1]).toBe('p13');
    expect(new Set(recent).size).toBe(RECENT_PAGE_LIMIT);
  });

  it('records page opens and navigates with the back and forward commands', async () => {
    await useTreeStore.getState().loadTree();
    const section = useTreeStore.getState().notebooks[0]?.sections[0];
    expect(section).toBeDefined();
    const first = useTreeStore.getState().getFlatPageOrder()[0];
    const secondId = await useTreeStore
      .getState()
      .createPage(section?.id ?? '', 'Second');
    await usePageStore.getState().openPage(first?.id ?? null);
    await usePageStore.getState().openPage(secondId);
    expect(useHistoryStore.getState().back).toEqual([first?.id]);

    await act(async () => {
      executeCommand('nav.back', commandContext(null));
      await navigateBack().catch(() => undefined);
    });
    await waitFor(() =>
      expect(usePageStore.getState().activePage?.id).toBe(first?.id),
    );
    expect(useHistoryStore.getState().forward).toContain(secondId);
    await act(async () => {
      await navigateForward();
    });
    expect(usePageStore.getState().activePage?.id).toBe(secondId);
  });
});

describe('page actions (UX-06)', () => {
  async function seedTwoSections(): Promise<{
    pageId: string;
    otherSectionId: string;
  }> {
    await useTreeStore.getState().loadTree();
    const notebook = useTreeStore.getState().notebooks[0];
    const otherSectionId = await useTreeStore
      .getState()
      .createSection(notebook?.id ?? '', 'Other');
    const pageId = useTreeStore.getState().getFlatPageOrder()[0]?.id ?? '';
    return { pageId, otherSectionId };
  }

  it('duplicates a page next to the original with a copy title', async () => {
    const { pageId } = await seedTwoSections();
    const copyId = await useTreeStore.getState().duplicatePage(pageId);
    const pages = useTreeStore.getState().getFlatPageOrder();
    const original = pages.find((page) => page.id === pageId);
    const copy = pages.find((page) => page.id === copyId);
    expect(copy?.title).toBe(`${original?.title} (copy)`);
    expect(copy?.sectionId).toBe(original?.sectionId);
    expect(pages.map((page) => page.id).indexOf(copyId)).toBe(
      pages.map((page) => page.id).indexOf(pageId) + 1,
    );
  });

  it('moves a page into another section', async () => {
    const { pageId, otherSectionId } = await seedTwoSections();
    await useTreeStore.getState().movePageToSection(pageId, otherSectionId);
    const moved = useTreeStore
      .getState()
      .getFlatPageOrder()
      .find((page) => page.id === pageId);
    expect(moved?.sectionId).toBe(otherSectionId);
  });

  it('stars and unstars pages and persists the flag', async () => {
    const { pageId } = await seedTwoSections();
    await usePageMetaStore.getState().toggleStar(pageId);
    expect(usePageMetaStore.getState().starred[pageId]).toBe(true);
    expect((await listPageMeta())[0]?.starred).toBe(true);
    usePageMetaStore.getState().reset();
    await usePageMetaStore.getState().load();
    expect(usePageMetaStore.getState().starred[pageId]).toBe(true);
    await usePageMetaStore.getState().toggleStar(pageId);
    expect((await listPageMeta())[0]?.starred).toBe(false);
  });

  it('remembers zoom per page with a debounce', async () => {
    const { pageId, otherSectionId } = await seedTwoSections();
    const otherPageId = await useTreeStore
      .getState()
      .createPage(otherSectionId, 'Other page');
    await usePageStore.getState().openPage(pageId);
    vi.useFakeTimers();
    usePageStore.getState().setZoom(1.5);
    expect(usePageMetaStore.getState().zoom[pageId]).toBeUndefined();
    await vi.advanceTimersByTimeAsync(500);
    vi.useRealTimers();
    expect(usePageMetaStore.getState().zoom[pageId]).toBe(1.5);
    await usePageStore.getState().openPage(otherPageId);
    expect(usePageStore.getState().zoom).toBe(1);
    await usePageStore.getState().openPage(pageId);
    expect(usePageStore.getState().zoom).toBe(1.5);
  });

  it('zoom presets set 100% and fit the page width', async () => {
    const { pageId } = await seedTwoSections();
    await usePageStore.getState().openPage(pageId);
    usePageStore.getState().setZoom(1.4);
    executeCommand('view.zoom100', commandContext(null));
    expect(usePageStore.getState().zoom).toBe(1);
    expect(pageWidthZoom(2000)).toBe(1);
    expect(pageWidthZoom(500)).toBeCloseTo(0.57, 2);
    expect(pageWidthZoom(100)).toBe(0.5);
  });
});

describe('saved indicator (QL-06)', () => {
  it('shows for 1.5 seconds after a save, then hides', () => {
    vi.useFakeTimers();
    useSavedStore.getState().flash();
    expect(useSavedStore.getState().visible).toBe(true);
    vi.advanceTimersByTime(SAVED_VISIBLE_MS - 1);
    expect(useSavedStore.getState().visible).toBe(true);
    vi.advanceTimersByTime(2);
    expect(useSavedStore.getState().visible).toBe(false);
  });

  it('restarts the timer on a second save', () => {
    vi.useFakeTimers();
    useSavedStore.getState().flash();
    vi.advanceTimersByTime(1000);
    useSavedStore.getState().flash();
    vi.advanceTimersByTime(1000);
    expect(useSavedStore.getState().visible).toBe(true);
    vi.advanceTimersByTime(600);
    expect(useSavedStore.getState().visible).toBe(false);
  });
});

describe('app-level quality of life', () => {
  it('shows the saved indicator after an edit is saved', async () => {
    await act(async () => {
      render(createElement(App));
    });
    await waitFor(() =>
      expect(usePageStore.getState().activePage).not.toBeNull(),
    );
    await act(async () => {
      usePageStore.getState().updateTitle('Renamed');
      await usePageStore.getState().flushSave();
    });
    await waitFor(() =>
      expect(screen.getByTestId('saved-indicator')).toBeTruthy(),
    );
  });

  it('lists 8 live shortcuts on an empty page and dismisses them for good', async () => {
    await act(async () => {
      render(createElement(App));
    });
    await waitFor(() =>
      expect(usePageStore.getState().activePage).not.toBeNull(),
    );
    await act(async () => {
      await useTreeStore
        .getState()
        .createPage(
          useTreeStore.getState().notebooks[0]?.sections[0]?.id ?? '',
          'Blank',
        )
        .then((id) => usePageStore.getState().openPage(id));
    });
    await waitFor(() =>
      expect(screen.getByTestId('empty-state-panel')).toBeTruthy(),
    );
    const rows = screen.getByTestId('empty-state-panel').querySelectorAll('li');
    expect(rows).toHaveLength(8);
    expect(screen.getByTestId('empty-state-row-newPage').textContent).toContain(
      keymapJson['nav.newPage'],
    );
    await act(async () => {
      fireEvent.click(screen.getByTestId('empty-state-dismiss'));
    });
    expect(screen.queryByTestId('empty-state-panel')).toBeNull();
    expect(useEmptyStateStore.getState().dismissed).toBe(true);
    useEmptyStateStore.getState().reset();
    await useEmptyStateStore.getState().load();
    expect(useEmptyStateStore.getState().dismissed).toBe(true);
  });
});

describe('to-do and image blocks (QL-01, QL-02)', () => {
  let editor: Editor | null = null;

  async function mount(docJson = createEmptyDocJson('')): Promise<Editor> {
    await act(async () => {
      render(
        createElement(SumiEditor, {
          pageId: 'qol-page',
          docJson,
          onDocChange: () => undefined,
          onEditorReady: (ready) => {
            editor = ready;
          },
        }),
      );
    });
    await waitFor(() => expect(editor).not.toBeNull());
    return editor as Editor;
  }

  function typeSpace(target: Editor): void {
    const { from, to } = target.state.selection;
    act(() => {
      target.view.someProp('handleTextInput', (handler) =>
        handler(target.view, from, to, ' ', () => target.state.tr),
      );
    });
  }

  afterEach(() => {
    editor = null;
  });

  it('turns "[] " at the line start into a to-do item', async () => {
    const target = await mount();
    await act(async () => {
      target.commands.focus('end');
      target.commands.insertContent('[]');
    });
    typeSpace(target);
    expect(target.state.doc.firstChild?.type.name).toBe('todoItem');
    expect(target.state.doc.firstChild?.attrs.checked).toBe(false);
  });

  it('toggles a to-do with the command and undoes it', async () => {
    const target = await mount(
      JSON.stringify({
        type: 'doc',
        content: [
          {
            type: 'todoItem',
            attrs: { checked: false },
            content: [{ type: 'text', text: 'write tests' }],
          },
        ],
      }),
    );
    await act(async () => {
      target.commands.focus('end');
    });
    act(() => {
      executeCommand('block.todoToggle', commandContext(target));
    });
    expect(target.getJSON().content?.[0]?.attrs?.checked).toBe(true);
    await waitFor(() =>
      expect(screen.getByTestId('todo-item').getAttribute('data-checked')).toBe(
        'true',
      ),
    );

    act(() => {
      target.commands.undo();
    });
    expect(target.getJSON().content?.[0]?.attrs?.checked).toBe(false);
  });

  it('toggles a to-do by clicking its checkbox', async () => {
    const target = await mount(
      JSON.stringify({
        type: 'doc',
        content: [
          {
            type: 'todoItem',
            attrs: { checked: false },
            content: [{ type: 'text', text: 'click me' }],
          },
        ],
      }),
    );
    await act(async () => {
      fireEvent.click(screen.getByTestId('todo-checkbox'));
    });
    expect(target.getJSON().content?.[0]?.attrs?.checked).toBe(true);
  });

  it('ignores a pen tap on the checkbox', async () => {
    const target = await mount(
      JSON.stringify({
        type: 'doc',
        content: [
          {
            type: 'todoItem',
            attrs: { checked: false },
            content: [{ type: 'text', text: 'pen' }],
          },
        ],
      }),
    );
    const checkbox = screen.getByTestId('todo-checkbox');
    await act(async () => {
      fireEvent.pointerDown(checkbox, { pointerType: 'pen' });
      fireEvent.click(checkbox);
    });
    expect(target.getJSON().content?.[0]?.attrs?.checked).toBe(false);
  });

  it('converts a paragraph into a to-do when toggling', async () => {
    const target = await mount(createEmptyDocJson('plain'));
    await act(async () => {
      target.commands.focus('end');
    });
    act(() => {
      executeCommand('block.todoToggle', commandContext(target));
    });
    expect(target.state.doc.firstChild?.type.name).toBe('todoItem');
  });

  it('saves a pasted image and inserts an image block', async () => {
    await useTreeStore.getState().loadTree();
    const pageId = useTreeStore.getState().getFlatPageOrder()[0]?.id ?? '';
    await usePageStore.getState().openPage(pageId);
    const target = await mount();
    const blob = new Blob([new Uint8Array([1, 2, 3, 4])], {
      type: 'image/png',
    });
    let inserted = false;
    await act(async () => {
      inserted = await insertImageBlob(target, blob, async () => ({
        width: 40,
        height: 20,
      }));
    });
    expect(inserted).toBe(true);
    const imageNode = target
      .getJSON()
      .content?.find((node) => node.type === 'image');
    const imageId = imageNode?.attrs?.imageId as string;
    expect(typeof imageId).toBe('string');
    const stored = await getImage(imageId);
    expect(stored.mime).toBe('image/png');
    expect(stored.width).toBe(40);
    expect(atob(stored.dataBase64).length).toBe(4);
  });

  it('rejects images over 20 MB with an error banner', async () => {
    await useTreeStore.getState().loadTree();
    await usePageStore
      .getState()
      .openPage(useTreeStore.getState().getFlatPageOrder()[0]?.id ?? '');
    const target = await mount();
    const huge = new Blob([new Uint8Array(MAX_IMAGE_BYTES + 1)], {
      type: 'image/png',
    });
    let inserted = true;
    await act(async () => {
      inserted = await insertImageBlob(target, huge, async () => ({
        width: 1,
        height: 1,
      }));
    });
    expect(inserted).toBe(false);
    expect(usePageStore.getState().saveStatus).toBe('error');
    expect(usePageStore.getState().saveError).toContain('20 MB');
  });

  it('resizes an image with the mouse handle and keeps the width undoable', async () => {
    const target = await mount(
      JSON.stringify({
        type: 'doc',
        content: [
          { type: 'image', attrs: { imageId: 'missing', width: null } },
          { type: 'paragraph', attrs: { id: 'p1', level: 1 } },
        ],
      }),
    );
    expect(await screen.findByTestId('image-resize-handle')).toBeTruthy();

    await act(async () => {
      target.commands.updateAttributes('image', { width: 300 });
    });
    expect(target.getJSON().content?.[0]?.attrs?.width).toBe(300);
    act(() => {
      target.commands.undo();
    });
    expect(target.getJSON().content?.[0]?.attrs?.width).toBeNull();
  });

  it('inserts an image block on drag-and-drop of a PNG file', async () => {
    const baseAdapter = createMemoryIpcAdapter();
    const saveImageSpy = vi.fn(baseAdapter.saveImage);
    setIpcAdapter({
      ...baseAdapter,
      saveImage: saveImageSpy,
    });

    await useTreeStore.getState().loadTree();
    const pageId = useTreeStore.getState().getFlatPageOrder()[0]?.id ?? '';
    await usePageStore.getState().openPage(pageId);
    const target = await mount();

    const originalImage = globalThis.Image;
    const originalCreateObjectUrl = URL.createObjectURL;
    const originalRevokeObjectUrl = URL.revokeObjectURL;
    const originalElementFromPoint = document.elementFromPoint;

    class MockImage {
      naturalWidth = 64;
      naturalHeight = 32;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }

    vi.stubGlobal('Image', MockImage);
    URL.createObjectURL = () => 'blob:mock-drop';
    URL.revokeObjectURL = () => undefined;
    document.elementFromPoint = () => target.view.dom;

    try {
      const file = new File([new Uint8Array([137, 80, 78, 71])], 'drop.png', {
        type: 'image/png',
      });
      const dropEvent = new Event('drop', {
        bubbles: true,
        cancelable: true,
      }) as unknown as DragEvent;
      Object.defineProperty(dropEvent, 'dataTransfer', {
        value: {
          files: [file],
          types: ['Files'],
          getData: () => '',
        },
      });
      Object.defineProperty(dropEvent, 'clientX', { value: 10 });
      Object.defineProperty(dropEvent, 'clientY', { value: 10 });

      await act(async () => {
        target.view.dom.dispatchEvent(dropEvent);
      });

      await waitFor(() => {
        expect(saveImageSpy).toHaveBeenCalledTimes(1);
        const imageNode = target
          .getJSON()
          .content?.find((node) => node.type === 'image');
        expect(imageNode).toBeTruthy();
      });
    } finally {
      vi.stubGlobal('Image', originalImage);
      URL.createObjectURL = originalCreateObjectUrl;
      URL.revokeObjectURL = originalRevokeObjectUrl;
      document.elementFromPoint = originalElementFromPoint;
    }
  });
});
