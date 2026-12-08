import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { insertInkWordsAtCaret } from '../src/editor/extensions/BlockActions';
import {
  listVersions,
  resetMemoryIpcAdapter,
  setInMemoryRecognitionStatus,
  setInMemoryRecognizedText,
  setInMemoryRecognizer,
} from '../src/ipc/client';
import type { NormalizedWordPayload } from '../src/ipc/types';
import { useEditorUiStore } from '../src/stores/editorUiStore';
import { useInkStore } from '../src/stores/inkStore';
import { useModeStore } from '../src/stores/modeStore';
import { usePageStore } from '../src/stores/pageStore';
import { useSettingsStore } from '../src/stores/settingsStore';
import { useSizeStore } from '../src/stores/sizeStore';
import { useTreeStore } from '../src/stores/treeStore';
import {
  encodeStrokes,
  outlineFromEncoded,
  resetInkEngine,
} from '../src/strip/inkEngine';
import {
  createSyntheticPointerEvent,
  dispatchPointerWithCompatClick,
} from './helpers/pointerEvents';

async function makeDummyWordPayload(): Promise<NormalizedWordPayload> {
  const strokes = [new Float32Array([2, 10, 0, 22, 10, 10])];
  const bytes = await encodeStrokes(strokes);
  const svgPath = await outlineFromEncoded(bytes, 2.2);
  return {
    width: 28,
    height: 18,
    baseline: 14,
    svgPath,
    strokesBytes: bytes,
    rawStrokesBytes: bytes,
  };
}

function dispatchShortcut(
  key: string,
  options: { ctrlKey?: boolean; shiftKey?: boolean; code?: string } = {},
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    ...(options.code !== undefined ? { code: options.code } : {}),
    ctrlKey: options.ctrlKey ?? true,
    shiftKey: options.shiftKey ?? false,
    bubbles: true,
    cancelable: true,
  });
  window.dispatchEvent(event);
  return event;
}

describe('Phase 5: QuickSwitcher, Global Search, Find on Page, TOC, Page Links, Backlinks, and History', () => {
  beforeEach(() => {
    resetMemoryIpcAdapter();
    resetInkEngine();
    useEditorUiStore.getState().reset();
    useModeStore.getState().reset();
    useSizeStore.getState().reset();
    useTreeStore.getState().reset();
    usePageStore.getState().reset();
    useInkStore.getState().reset();
    useSettingsStore.getState().reset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    resetMemoryIpcAdapter();
    resetInkEngine();
  });

  async function mountApp(): Promise<Editor> {
    await act(async () => {
      render(createElement(App));
    });
    await waitFor(() => {
      expect(screen.getByTestId('page-body-editor')).toBeTruthy();
      expect(useEditorUiStore.getState().activeEditor).not.toBeNull();
    });
    return useEditorUiStore.getState().activeEditor as Editor;
  }

  it('NV-03: Ctrl+Q opens Quick Switcher, fuzzy filters pages, navigates on Enter, and never quits', async () => {
    await mountApp();

    let mergePageId = '';
    let rustPageId = '';
    await act(async () => {
      const nbDsa = useTreeStore.getState().notebooks[0];
      const secId = nbDsa?.sections[0]?.id ?? '';
      mergePageId = await useTreeStore
        .getState()
        .createPage(secId, 'Merge Sort');
      const nbRust = await useTreeStore.getState().createNotebook('Rust');
      const secRust = await useTreeStore
        .getState()
        .createSection(nbRust, 'Ownership');
      rustPageId = await useTreeStore
        .getState()
        .createPage(secRust, 'Borrow Checker');
    });

    let ctrlQ!: KeyboardEvent;
    act(() => {
      ctrlQ = dispatchShortcut('q');
    });
    expect(ctrlQ.defaultPrevented).toBe(true);

    await waitFor(() => {
      expect(screen.getByTestId('quick-switcher-modal')).toBeTruthy();
    });
    const modal = screen.getByTestId('quick-switcher-modal');
    expect(modal.style.width).toBe('560px');

    expect(
      screen.getByTestId(`quick-switcher-item-${mergePageId}`).textContent,
    ).toContain('DSA · Divide and Conquer');
    expect(
      screen.getByTestId(`quick-switcher-item-${rustPageId}`).textContent,
    ).toContain('Rust · Ownership');

    const input = screen.getByTestId('quick-switcher-input');
    act(() => {
      fireEvent.change(input, { target: { value: 'ms' } });
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId(`quick-switcher-item-${mergePageId}`),
      ).toBeTruthy();
      expect(
        screen.queryByTestId(`quick-switcher-item-${rustPageId}`),
      ).toBeNull();
    });

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    await waitFor(() => {
      expect(screen.queryByTestId('quick-switcher-modal')).toBeNull();
      expect(usePageStore.getState().activePage?.id).toBe(mergePageId);
    });

    act(() => {
      dispatchShortcut('q');
    });
    await waitFor(() => {
      expect(screen.getByTestId('quick-switcher-modal')).toBeTruthy();
    });
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await waitFor(() => {
      expect(screen.queryByTestId('quick-switcher-modal')).toBeNull();
    });
  });

  it('NV-07, RC-02: Ctrl+Shift+F searches typed text, filters callout kinds, finds ink-only "mergesort", and shows recognition status', async () => {
    const editor = await mountApp();

    const quickSortId = usePageStore.getState().activePage?.id ?? '';
    const secId = useTreeStore.getState().notebooks[0]?.sections[0]?.id ?? '';

    await act(async () => {
      editor.commands.setContent({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { id: 'qs-body', level: 1 },
            content: [{ type: 'text', text: 'Divide array using pivot index' }],
          },
          {
            type: 'callout',
            attrs: { id: 'qs-mistake', kind: 'mistake' },
            content: [
              {
                type: 'paragraph',
                attrs: { id: 'qs-mistake-p', level: 1 },
                content: [
                  { type: 'text', text: 'off by one infinite recursion' },
                ],
              },
            ],
          },
        ],
      });
      await usePageStore.getState().flushSave();
    });

    let keyCalloutPageId = '';
    let inkOnlyPageId = '';
    let inkWordId = '';
    const wordPayload = await makeDummyWordPayload();

    await act(async () => {
      keyCalloutPageId = await useTreeStore
        .getState()
        .createPage(secId, 'Binary Search');
      await usePageStore.getState().openPage(keyCalloutPageId);
    });

    await waitFor(() => {
      expect(usePageStore.getState().activePage?.id).toBe(keyCalloutPageId);
    });

    await act(async () => {
      const ed2 = useEditorUiStore.getState().activeEditor as Editor;
      ed2.commands.setContent({
        type: 'doc',
        content: [
          {
            type: 'callout',
            attrs: { id: 'bs-key', kind: 'key' },
            content: [
              {
                type: 'paragraph',
                attrs: { id: 'bs-key-p', level: 1 },
                content: [{ type: 'text', text: 'off by one invariant check' }],
              },
            ],
          },
        ],
      });
      await usePageStore.getState().flushSave();
    });

    await act(async () => {
      inkOnlyPageId = await useTreeStore
        .getState()
        .createPage(secId, 'Lab Handwriting');
      await usePageStore.getState().openPage(inkOnlyPageId);
    });

    await waitFor(() => {
      expect(usePageStore.getState().activePage?.id).toBe(inkOnlyPageId);
    });

    await act(async () => {
      const ed3 = useEditorUiStore.getState().activeEditor as Editor;
      ed3.commands.setContent({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { id: 'ink-para-1', level: 1 },
          },
        ],
      });
      ed3.commands.setTextSelection(1);
      const ids = insertInkWordsAtCaret(ed3, [wordPayload], 1, 0, 'inline');
      inkWordId = ids[0] ?? '';
      await usePageStore.getState().flushSave();
    });
    expect(inkWordId.length).toBeGreaterThan(0);

    await act(async () => {
      await usePageStore.getState().openPage(quickSortId);
    });

    act(() => {
      dispatchShortcut('F', { shiftKey: true });
    });

    await waitFor(() => {
      expect(screen.getByTestId('search-modal')).toBeTruthy();
      expect(screen.getByTestId('search-recognition-status').textContent).toBe(
        'Handwriting: 1 pending',
      );
    });

    setInMemoryRecognizer((word) =>
      word.id === inkWordId ? 'mergesort' : null,
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId('search-reindex-btn'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('search-recognition-status').textContent).toBe(
        'Handwriting: 0 pending',
      );
    });

    const searchInput = screen.getByTestId('search-modal-input');
    act(() => {
      fireEvent.change(searchInput, { target: { value: 'mergesort' } });
    });

    await waitFor(
      () => {
        const hit = screen.getByTestId(`search-hit-${inkOnlyPageId}-0`);
        expect(hit.getAttribute('data-matched-field')).toBe('ink');
        expect(hit.textContent).toContain('Lab Handwriting');
        expect(hit.textContent).toContain('Ink');
        expect(hit.textContent).toContain('mergesort');
      },
      { timeout: 1500 },
    );

    act(() => {
      fireEvent.change(searchInput, { target: { value: 'off by one' } });
      fireEvent.click(screen.getByTestId('search-filter-mistake'));
    });

    await waitFor(
      () => {
        expect(screen.getByTestId(`search-hit-${quickSortId}-0`)).toBeTruthy();
        expect(
          screen.queryByTestId(`search-hit-${keyCalloutPageId}-0`),
        ).toBeNull();
        expect(
          screen.queryByTestId(`search-hit-${keyCalloutPageId}-1`),
        ).toBeNull();
      },
      { timeout: 1500 },
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId(`search-hit-${quickSortId}-0`));
    });

    await waitFor(() => {
      expect(screen.queryByTestId('search-modal')).toBeNull();
      expect(usePageStore.getState().activePage?.id).toBe(quickSortId);
      const highlighted = document.querySelector(
        '[data-sumi-block-highlight="true"]',
      );
      expect(highlighted?.getAttribute('data-block-id')).toBe('qs-mistake');
    });

    setInMemoryRecognitionStatus(false, 'WinRT recognizer missing');
    act(() => {
      dispatchShortcut('F', { shiftKey: true });
    });
    await waitFor(() => {
      expect(
        screen.getByTestId('search-recognition-status').textContent,
      ).toContain('Unavailable: WinRT recognizer missing');
    });

    setInMemoryRecognizedText(inkOnlyPageId, inkWordId, 'mergesort');
  });

  it('NV-07, IN-01: Ctrl+F FindOnPageBar matches typed, code, and recognized ink, cycles Next/Prev, closes on Esc, and blocks pen', async () => {
    const editor = await mountApp();
    const pageId = usePageStore.getState().activePage?.id ?? '';
    const wordPayload = await makeDummyWordPayload();
    let inkWordId = '';

    await act(async () => {
      editor.commands.setContent({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { id: 'fp-1', level: 1 },
            content: [{ type: 'text', text: 'First pivot and second pivot' }],
          },
          {
            type: 'codeBlock',
            attrs: { id: 'fp-code', language: 'cpp', collapsed: false },
            content: [{ type: 'text', text: 'int pivot = arr[hi];' }],
          },
          {
            type: 'paragraph',
            attrs: { id: 'fp-ink-p', level: 1 },
            content: [{ type: 'text', text: 'Ink: ' }],
          },
        ],
      });
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      const ids = insertInkWordsAtCaret(editor, [wordPayload], 1, 0, 'inline');
      inkWordId = ids[0] ?? '';
      await usePageStore.getState().flushSave();
    });

    act(() => {
      useInkStore.getState().applyRecognizedTexts([
        {
          id: inkWordId,
          pageId,
          sizeLevel: 1,
          color: 0,
          width: 28,
          height: 18,
          baseline: 14,
          strokes: wordPayload.strokesBytes,
          rawStrokes: wordPayload.rawStrokesBytes,
          recognizedText: 'pivot',
        },
      ]);
    });

    act(() => {
      dispatchShortcut('f');
    });

    await waitFor(() => {
      expect(screen.getByTestId('find-on-page-bar')).toBeTruthy();
    });

    const findInput = screen.getByTestId('find-on-page-input');
    act(() => {
      fireEvent.change(findInput, { target: { value: 'pivot' } });
    });

    await waitFor(() => {
      expect(screen.getByTestId('find-on-page-count').textContent).toBe(
        'Match 1 of 4',
      );
    });

    const nextBtn = screen.getByTestId('find-on-page-next');
    const penAttempt = dispatchPointerWithCompatClick(
      nextBtn,
      createSyntheticPointerEvent('pointerdown', {
        pointerType: 'pen',
        buttons: 1,
        clientX: 10,
        clientY: 10,
      }),
    );
    expect(penAttempt.pointerDownCancelled).toBe(true);
    expect(penAttempt.compatClickFired).toBe(false);
    expect(screen.getByTestId('find-on-page-count').textContent).toBe(
      'Match 1 of 4',
    );

    act(() => {
      fireEvent.click(nextBtn);
    });
    expect(screen.getByTestId('find-on-page-count').textContent).toBe(
      'Match 2 of 4',
    );

    act(() => {
      fireEvent.keyDown(findInput, {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      });
    });
    expect(screen.getByTestId('find-on-page-count').textContent).toBe(
      'Match 3 of 4',
    );

    act(() => {
      fireEvent.keyDown(findInput, {
        key: 'Enter',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      });
    });
    expect(screen.getByTestId('find-on-page-count').textContent).toBe(
      'Match 2 of 4',
    );

    act(() => {
      fireEvent.click(screen.getByTestId('find-on-page-prev'));
    });
    expect(screen.getByTestId('find-on-page-count').textContent).toBe(
      'Match 1 of 4',
    );

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    await waitFor(() => {
      expect(screen.queryByTestId('find-on-page-bar')).toBeNull();
      expect(document.querySelectorAll('.sumi-find-match')).toHaveLength(0);
    });
  });

  it('NV-05: Ctrl+R opens Table of Contents for headings and jumps to selected heading on Enter', async () => {
    const editor = await mountApp();

    await act(async () => {
      editor.commands.setContent({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { id: 'h-top', level: 3 },
            content: [{ type: 'text', text: 'Quick Sort Overview' }],
          },
          {
            type: 'paragraph',
            attrs: { id: 'b-1', level: 1 },
            content: [{ type: 'text', text: 'Normal body paragraph' }],
          },
          {
            type: 'paragraph',
            attrs: { id: 'h-sub', level: 2 },
            content: [{ type: 'text', text: 'Partition Step' }],
          },
        ],
      });
    });

    let ctrlR!: KeyboardEvent;
    act(() => {
      ctrlR = dispatchShortcut('r');
    });
    expect(ctrlR.defaultPrevented).toBe(true);

    await waitFor(() => {
      expect(screen.getByTestId('toc-modal')).toBeTruthy();
    });

    expect(screen.getByTestId('toc-item-h-top')).toBeTruthy();
    expect(screen.getByTestId('toc-item-h-sub')).toBeTruthy();
    expect(screen.queryByTestId('toc-item-b-1')).toBeNull();

    act(() => {
      fireEvent.change(screen.getByTestId('toc-modal-input'), {
        target: { value: 'Partition' },
      });
    });

    await waitFor(() => {
      expect(screen.queryByTestId('toc-item-h-top')).toBeNull();
      expect(screen.getByTestId('toc-item-h-sub')).toBeTruthy();
    });

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    await waitFor(() => {
      expect(screen.queryByTestId('toc-modal')).toBeNull();
      const highlighted = document.querySelector(
        '[data-sumi-block-highlight="true"]',
      );
      expect(highlighted?.getAttribute('data-block-id')).toBe('h-sub');
    });
  });

  it('NV-06, IN-01: Ctrl+K inserts pageLink mark, Backlinks footer displays & navigates on mouse click while blocking pen', async () => {
    const editor = await mountApp();

    const pageAId = usePageStore.getState().activePage?.id ?? '';
    const secId = useTreeStore.getState().notebooks[0]?.sections[0]?.id ?? '';
    let pageBId = '';

    await act(async () => {
      pageBId = await useTreeStore
        .getState()
        .createPage(secId, 'Target Algorithm');
    });

    await act(async () => {
      editor.commands.setContent({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { id: 'p-link', level: 1 },
            content: [{ type: 'text', text: 'See ' }],
          },
        ],
      });
      editor.commands.setTextSelection(5);
    });

    act(() => {
      dispatchShortcut('k');
    });

    await waitFor(() => {
      expect(screen.getByTestId('page-link-modal')).toBeTruthy();
    });

    act(() => {
      fireEvent.change(screen.getByTestId('page-link-modal-input'), {
        target: { value: 'Target Algorithm' },
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId(`page-link-item-${pageBId}`)).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId(`page-link-item-${pageBId}`));
    });

    await waitFor(() => {
      expect(screen.queryByTestId('page-link-modal')).toBeNull();
    });

    const linkEl = document.querySelector(
      'a[data-sumi-page-link="true"]',
    ) as HTMLAnchorElement | null;
    expect(linkEl).not.toBeNull();
    expect(linkEl?.getAttribute('href')).toBe(`sumi://page/${pageBId}`);
    expect(linkEl?.getAttribute('data-page-id')).toBe(pageBId);
    expect(linkEl?.textContent).toBe('Target Algorithm');

    await act(async () => {
      await usePageStore.getState().flushSave();
    });

    const penClickOnLink = dispatchPointerWithCompatClick(
      linkEl as HTMLAnchorElement,
      createSyntheticPointerEvent('pointerdown', {
        pointerType: 'pen',
        buttons: 1,
        clientX: 40,
        clientY: 40,
      }),
    );
    expect(penClickOnLink.pointerDownCancelled).toBe(true);
    expect(penClickOnLink.compatClickFired).toBe(false);
    expect(usePageStore.getState().activePage?.id).toBe(pageAId);

    const syntheticPenClick = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(syntheticPenClick, 'pointerType', { value: 'pen' });
    act(() => {
      linkEl?.dispatchEvent(syntheticPenClick);
    });
    expect(usePageStore.getState().activePage?.id).toBe(pageAId);

    await act(async () => {
      fireEvent.click(linkEl as HTMLAnchorElement);
    });

    await waitFor(() => {
      expect(usePageStore.getState().activePage?.id).toBe(pageBId);
      expect(screen.getByTestId(`backlink-item-${pageAId}`)).toBeTruthy();
    });

    const backlinkBtn = screen.getByTestId(`backlink-item-${pageAId}`);
    const penOverBacklink = dispatchPointerWithCompatClick(
      backlinkBtn,
      createSyntheticPointerEvent('pointerdown', {
        pointerType: 'pen',
        buttons: 1,
        clientX: 30,
        clientY: 30,
      }),
    );
    expect(penOverBacklink.pointerDownCancelled).toBe(true);
    expect(usePageStore.getState().activePage?.id).toBe(pageBId);

    await act(async () => {
      fireEvent.click(backlinkBtn);
    });

    await waitFor(() => {
      expect(usePageStore.getState().activePage?.id).toBe(pageAId);
    });
  });

  it('DB-04: Ctrl+H creates named checkpoint, restores earlier version, and saves auto/periodic checkpoints', async () => {
    const setIntervalSpy = vi.spyOn(window, 'setInterval');
    const editor = await mountApp();
    const pageAId = usePageStore.getState().activePage?.id ?? '';
    const secId = useTreeStore.getState().notebooks[0]?.sections[0]?.id ?? '';
    let pageBId = '';

    await act(async () => {
      pageBId = await useTreeStore.getState().createPage(secId, 'Second Page');
      editor.commands.setContent({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { id: 'v-p1', level: 1 },
            content: [{ type: 'text', text: 'Stable baseline notes' }],
          },
        ],
      });
      await usePageStore.getState().flushSave();
    });

    act(() => {
      dispatchShortcut('h');
    });

    await waitFor(() => {
      expect(screen.getByTestId('history-modal')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.change(screen.getByTestId('history-checkpoint-name-input'), {
        target: { value: 'Baseline v1' },
      });
      fireEvent.click(screen.getByTestId('history-save-checkpoint-btn'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('history-version-list').textContent).toContain(
        'Baseline v1',
      );
    });

    const versionsAfterSave = await listVersions(pageAId);
    const baselineVersion = versionsAfterSave.find(
      (v) => v.label === 'Baseline v1',
    );
    expect(baselineVersion).toBeDefined();

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    await waitFor(() => {
      expect(screen.queryByTestId('history-modal')).toBeNull();
    });

    await act(async () => {
      editor.commands.setContent({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { id: 'v-p1', level: 1 },
            content: [{ type: 'text', text: 'Accidental overwrite' }],
          },
        ],
      });
      await usePageStore.getState().flushSave();
    });

    act(() => {
      dispatchShortcut('h');
    });

    await waitFor(() => {
      expect(
        screen.getByTestId(`history-restore-btn-${baselineVersion?.id ?? 0}`),
      ).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(
        screen.getByTestId(`history-restore-btn-${baselineVersion?.id ?? 0}`),
      );
    });

    await act(async () => {
      fireEvent.click(
        screen.getByTestId(
          `history-restore-confirm-btn-${baselineVersion?.id ?? 0}`,
        ),
      );
    });

    await waitFor(() => {
      expect(screen.queryByTestId('history-modal')).toBeNull();
      expect(screen.getByTestId('page-body-editor').textContent).toContain(
        'Stable baseline notes',
      );
      expect(screen.getByTestId('page-body-editor').textContent).not.toContain(
        'Accidental overwrite',
      );
    });

    await act(async () => {
      editor.commands.setContent({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { id: 'v-p1', level: 1 },
            content: [{ type: 'text', text: 'Edited before leaving' }],
          },
        ],
      });
      await usePageStore.getState().openPage(pageBId);
    });

    const versionsOnLeave = await listVersions(pageAId);
    expect(versionsOnLeave.some((v) => v.label === 'Auto checkpoint')).toBe(
      true,
    );

    const periodicCall = setIntervalSpy.mock.calls.find(
      ([, delay]) => delay === 300_000,
    );
    expect(periodicCall).toBeDefined();
    const runPeriodicCheckpoint = periodicCall?.[0] as () => void;
    await act(async () => {
      const edB = useEditorUiStore.getState().activeEditor as Editor;
      edB.commands.insertContent('Periodic edit content');
      runPeriodicCheckpoint();
      await usePageStore.getState().flushSave();
    });

    const versionsPeriodic = await listVersions(pageBId);
    expect(
      versionsPeriodic.some((v) => v.label === 'Periodic checkpoint'),
    ).toBe(true);
  });
});
