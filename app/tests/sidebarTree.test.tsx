import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { generateNKeysBetween } from 'fractional-indexing';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import {
  createMemoryIpcAdapter,
  resetMemoryIpcAdapter,
  setIpcAdapter,
} from '../src/ipc/client';
import type { PageSummary } from '../src/ipc/types';
import { Sidebar } from '../src/sidebar/Sidebar';
import { useModeStore } from '../src/stores/modeStore';
import { usePageStore } from '../src/stores/pageStore';
import { useTreeStore } from '../src/stores/treeStore';
import {
  createSyntheticPointerEvent,
  dispatchPointerWithCompatClick,
} from './helpers/pointerEvents';

describe('Sidebar tree', () => {
  beforeEach(() => {
    resetMemoryIpcAdapter();
    useModeStore.getState().reset();
    useTreeStore.getState().reset();
    usePageStore.getState().reset();
  });

  afterEach(() => {
    resetMemoryIpcAdapter();
  });

  it('virtualizes 1,000 pages cleanly without rendering all DOM nodes', async () => {
    const keys = generateNKeysBetween(null, null, 1000);
    const now = Date.now();
    const pages: PageSummary[] = keys.map((sortKey, idx) => ({
      id: `page-${idx}`,
      sectionId: 'sec-1',
      title: `Page ${idx}`,
      sortKey,
      template: null,
      rev: 0,
      createdAt: now,
      updatedAt: now,
    }));

    const baseAdapter = createMemoryIpcAdapter({ empty: true });
    setIpcAdapter({
      ...baseAdapter,
      listTree: async () => ({
        notebooks: [
          {
            id: 'nb-1',
            name: 'Big Notebook',
            sortKey: 'a0',
            defaultCodeLang: 'cpp',
            ruleSpacing: 28,
            createdAt: now,
            updatedAt: now,
            sections: [
              {
                id: 'sec-1',
                notebookId: 'nb-1',
                name: 'Many Pages',
                sortKey: 'a0',
                createdAt: now,
                updatedAt: now,
                pages,
              },
            ],
          },
        ],
        trash: [],
      }),
    });

    await act(async () => {
      await useTreeStore.getState().loadTree();
      render(createElement(Sidebar));
    });

    const container = screen.getByTestId('sidebar-virtual-container');
    expect(container.style.height).toBe(`${1002 * 28}px`);

    const renderedPages = screen.getAllByTestId(/^tree-page-/);
    expect(renderedPages.length).toBeGreaterThan(0);
    expect(renderedPages.length).toBeLessThan(60);
    expect(screen.getByText('Page 0')).toBeTruthy();
  });

  it('supports create, rename, reorder with fractional-indexing, trash, and restore', async () => {
    resetMemoryIpcAdapter({ empty: true });
    await act(async () => {
      await useTreeStore.getState().loadTree();
      render(createElement(Sidebar));
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('new-notebook-btn'));
    });
    fireEvent.change(screen.getByTestId('create-notebook-input'), {
      target: { value: 'Rust' },
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId('create-notebook-submit'));
    });

    await waitFor(() => {
      expect(screen.getByLabelText('Add section to Rust')).toBeTruthy();
      expect(screen.getByTestId('sidebar-active-notebook').textContent).toBe(
        'Rust',
      );
    });

    const nbId = useTreeStore.getState().notebooks[0]?.id;
    expect(nbId).toBeDefined();

    await act(async () => {
      fireEvent.click(screen.getByLabelText('Add section to Rust'));
    });
    fireEvent.change(screen.getByTestId('create-section-input'), {
      target: { value: 'Ownership' },
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId('create-section-submit'));
    });

    await waitFor(() => {
      expect(screen.getByText('Ownership')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(screen.getByLabelText('New page in Ownership'));
    });
    await act(async () => {
      fireEvent.click(screen.getByLabelText('New page in Ownership'));
    });

    await waitFor(() => {
      const flat = useTreeStore.getState().getFlatPageOrder();
      expect(flat).toHaveLength(2);
    });

    const firstId = useTreeStore.getState().getFlatPageOrder()[0]?.id ?? '';
    const secondId = useTreeStore.getState().getFlatPageOrder()[1]?.id ?? '';
    const secId = useTreeStore.getState().notebooks[0]?.sections[0]?.id ?? '';

    await act(async () => {
      fireEvent.click(
        screen.getAllByLabelText('Rename Untitled')[0] as HTMLElement,
      );
    });
    fireEvent.change(screen.getByTestId(`rename-input-${firstId}`), {
      target: { value: 'Borrow Checker' },
    });
    await act(async () => {
      fireEvent.keyDown(screen.getByTestId(`rename-input-${firstId}`), {
        key: 'Enter',
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Borrow Checker')).toBeTruthy();
    });

    await act(async () => {
      await useTreeStore.getState().reorderNode('page', secondId, secId, 0);
    });
    expect(
      useTreeStore
        .getState()
        .getFlatPageOrder()
        .map((p) => p.id),
    ).toEqual([secondId, firstId]);

    await act(async () => {
      fireEvent.click(screen.getByLabelText('Trash Borrow Checker'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('trash-toggle-btn').textContent).toContain(
        'Trash (1)',
      );
    });
    expect(screen.queryByTestId(`tree-page-${firstId}`)).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByTestId('trash-toggle-btn'));
    });
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Restore Borrow Checker'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('trash-toggle-btn').textContent).toContain(
        'Trash (0)',
      );
      expect(screen.getByTestId(`tree-page-${firstId}`)).toBeTruthy();
    });
  });

  it('IN-01: pen click over sidebar page does not switch active page while mouse click does', async () => {
    await act(async () => {
      render(createElement(App));
    });

    await waitFor(() => {
      expect(usePageStore.getState().activePage?.title).toBe('Quick Sort');
    });

    const secId = useTreeStore.getState().notebooks[0]?.sections[0]?.id ?? '';
    let secondPageId = '';
    await act(async () => {
      secondPageId = await useTreeStore
        .getState()
        .createPage(secId, 'Merge Sort');
    });

    const mergeSortBtn = screen.getByTestId(`tree-select-page-${secondPageId}`);

    act(() => {
      const penResult = dispatchPointerWithCompatClick(
        mergeSortBtn,
        createSyntheticPointerEvent('pointerdown', {
          pointerType: 'pen',
          buttons: 1,
          pressure: 0.7,
        }),
      );
      expect(penResult.pointerDownCancelled).toBe(true);
      expect(penResult.compatClickFired).toBe(false);
    });
    expect(usePageStore.getState().activePage?.title).toBe('Quick Sort');

    await act(async () => {
      const mouseResult = dispatchPointerWithCompatClick(
        mergeSortBtn,
        createSyntheticPointerEvent('pointerdown', {
          pointerType: 'mouse',
          buttons: 1,
        }),
      );
      expect(mouseResult.pointerDownCancelled).toBe(false);
      expect(mouseResult.compatClickFired).toBe(true);
    });

    await waitFor(() => {
      expect(usePageStore.getState().activePage?.id).toBe(secondPageId);
      expect(usePageStore.getState().activePage?.title).toBe('Merge Sort');
    });

    const sidebar = screen.getByTestId('sidebar');
    const handle = screen.getByTestId('sidebar-resize-handle');
    expect(sidebar.style.width).toBe('240px');

    act(() => {
      handle.dispatchEvent(
        createSyntheticPointerEvent('pointerdown', {
          pointerType: 'mouse',
          buttons: 1,
          clientX: 240,
          clientY: 100,
        }),
      );
      window.dispatchEvent(
        createSyntheticPointerEvent('pointermove', {
          pointerType: 'mouse',
          buttons: 1,
          clientX: 400,
          clientY: 100,
        }),
      );
      window.dispatchEvent(
        createSyntheticPointerEvent('pointerup', {
          pointerType: 'mouse',
          buttons: 0,
          clientX: 400,
          clientY: 100,
        }),
      );
    });
    expect(sidebar.style.width).toBe('360px');

    act(() => {
      handle.dispatchEvent(
        createSyntheticPointerEvent('pointerdown', {
          pointerType: 'mouse',
          buttons: 1,
          clientX: 360,
          clientY: 100,
        }),
      );
      window.dispatchEvent(
        createSyntheticPointerEvent('pointermove', {
          pointerType: 'mouse',
          buttons: 1,
          clientX: 120,
          clientY: 100,
        }),
      );
      window.dispatchEvent(
        createSyntheticPointerEvent('pointerup', {
          pointerType: 'mouse',
          buttons: 0,
          clientX: 120,
          clientY: 100,
        }),
      );
    });
    expect(sidebar.style.width).toBe('180px');
  });
});
