import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HistoryModal } from '../src/components/HistoryModal';
import { TrashScreen } from '../src/components/TrashScreen';
import {
  createNotebook,
  createPage,
  createSection,
  getPage,
  listTrash,
  listVersions,
  resetMemoryIpcAdapter,
  trashPage,
} from '../src/ipc/client';
import { usePageStore } from '../src/stores/pageStore';
import { useTreeStore } from '../src/stores/treeStore';

async function seedTrashedPage(title: string): Promise<string> {
  const nb = await createNotebook('Physics');
  const sec = await createSection(nb, 'Optics');
  const page = await createPage(sec, title);
  await trashPage(page);
  return page;
}

describe('Phase 6: TrashScreen', () => {
  beforeEach(() => {
    resetMemoryIpcAdapter();
    useTreeStore.getState().reset();
    usePageStore.getState().reset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    resetMemoryIpcAdapter();
  });

  it('DB-05: lists trashed pages with location and days left', async () => {
    const pageId = await seedTrashedPage('Lenses');
    await act(async () => {
      render(createElement(TrashScreen, { open: true, onClose: () => {} }));
    });
    await waitFor(() => {
      expect(screen.getByTestId(`trash-item-${pageId}`)).toBeTruthy();
    });
    const text = screen.getByTestId(`trash-item-${pageId}`).textContent ?? '';
    expect(text).toContain('Lenses');
    expect(text).toContain('Physics › Optics');
    expect(text).toContain('30 days left');
  });

  it('DB-05: shows the empty state when nothing is trashed', async () => {
    await act(async () => {
      render(createElement(TrashScreen, { open: true, onClose: () => {} }));
    });
    await waitFor(() => {
      expect(screen.getByTestId('trash-empty-state')).toBeTruthy();
    });
  });

  it('DB-05: Restore calls the backend and notifies the caller', async () => {
    const pageId = await seedTrashedPage('Lenses');
    const onRestored = vi.fn();
    await act(async () => {
      render(
        createElement(TrashScreen, {
          open: true,
          onClose: () => {},
          onRestored,
        }),
      );
    });
    await waitFor(() => {
      expect(screen.getByTestId(`trash-restore-btn-${pageId}`)).toBeTruthy();
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId(`trash-restore-btn-${pageId}`));
    });
    await waitFor(() => {
      expect(onRestored).toHaveBeenCalledWith(pageId);
      expect(screen.getByTestId('trash-empty-state')).toBeTruthy();
    });
    expect(await listTrash()).toHaveLength(0);
    expect((await getPage(pageId)).deletedAt).toBeNull();
  });

  it('DB-05: Delete forever needs confirmation and can be cancelled', async () => {
    const pageId = await seedTrashedPage('Lenses');
    await act(async () => {
      render(createElement(TrashScreen, { open: true, onClose: () => {} }));
    });
    await waitFor(() => {
      expect(screen.getByTestId(`trash-purge-btn-${pageId}`)).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId(`trash-purge-btn-${pageId}`));
    expect(await listTrash()).toHaveLength(1);
    fireEvent.click(screen.getByTestId(`trash-purge-cancel-btn-${pageId}`));
    expect(screen.getByTestId(`trash-purge-btn-${pageId}`)).toBeTruthy();
    expect(await listTrash()).toHaveLength(1);

    fireEvent.click(screen.getByTestId(`trash-purge-btn-${pageId}`));
    await act(async () => {
      fireEvent.click(screen.getByTestId(`trash-purge-confirm-btn-${pageId}`));
    });
    await waitFor(() => {
      expect(screen.getByTestId('trash-empty-state')).toBeTruthy();
    });
    expect(await listTrash()).toHaveLength(0);
  });

  it('DB-05: Empty trash needs confirmation', async () => {
    await seedTrashedPage('Lenses');
    await act(async () => {
      render(createElement(TrashScreen, { open: true, onClose: () => {} }));
    });
    await waitFor(() => {
      expect(screen.getByTestId('trash-empty-btn')).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId('trash-empty-btn'));
    expect(await listTrash()).toHaveLength(1);
    await act(async () => {
      fireEvent.click(screen.getByTestId('trash-empty-confirm-btn'));
    });
    await waitFor(() => {
      expect(screen.getByTestId('trash-empty-state')).toBeTruthy();
    });
    expect(await listTrash()).toHaveLength(0);
  });

  it('Esc closes the screen', async () => {
    const onClose = vi.fn();
    await act(async () => {
      render(createElement(TrashScreen, { open: true, onClose }));
    });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Phase 6: HistoryModal', () => {
  beforeEach(() => {
    resetMemoryIpcAdapter();
    useTreeStore.getState().reset();
    usePageStore.getState().reset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    resetMemoryIpcAdapter();
  });

  async function openPageWithVersions(): Promise<string> {
    const nb = await createNotebook('Notes');
    const sec = await createSection(nb, 'Main');
    const pageId = await createPage(sec, 'History page');
    await usePageStore.getState().openPage(pageId);
    usePageStore.getState().updateDocJson(
      JSON.stringify({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { id: 'p1', level: 1 },
            content: [{ type: 'text', text: 'First snapshot body' }],
          },
        ],
      }),
      [],
    );
    await usePageStore.getState().flushSave();
    await usePageStore.getState().createCheckpoint('First');
    usePageStore.getState().updateDocJson(
      JSON.stringify({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { id: 'p2', level: 2 },
            content: [{ type: 'text', text: 'Second snapshot body' }],
          },
          {
            type: 'codeBlock',
            attrs: { id: 'c1', language: 'cpp' },
            content: [{ type: 'text', text: 'int main() {}' }],
          },
        ],
      }),
      [],
    );
    await usePageStore.getState().flushSave();
    await usePageStore.getState().createCheckpoint('Second');
    return pageId;
  }

  it('DB-04: lists labelled versions and restores only after confirmation', async () => {
    const pageId = await openPageWithVersions();
    const onClose = vi.fn();
    await act(async () => {
      render(createElement(HistoryModal, { open: true, onClose }));
    });
    const versions = await listVersions(pageId);
    expect(versions.length).toBe(2);
    await waitFor(() => {
      expect(screen.getByTestId('history-version-list').textContent).toContain(
        'First',
      );
    });
    const target = versions[versions.length - 1];
    const targetId = target?.id ?? 0;

    fireEvent.click(screen.getByTestId(`history-restore-btn-${targetId}`));
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(
        screen.getByTestId(`history-restore-confirm-btn-${targetId}`),
      );
    });
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('DB-04: Up/Down moves selection and Enter then Enter restores', async () => {
    await openPageWithVersions();
    const onClose = vi.fn();
    await act(async () => {
      render(createElement(HistoryModal, { open: true, onClose }));
    });
    await waitFor(() => {
      expect(screen.getAllByTestId(/^history-version-\d+$/)).toHaveLength(2);
    });
    const rows = screen.getAllByTestId(/^history-version-\d+$/);
    expect(rows[0]?.getAttribute('aria-current')).toBe('true');

    const dialog = screen.getByTestId('history-modal');
    fireEvent.keyDown(dialog, { key: 'ArrowDown' });
    expect(rows[1]?.getAttribute('aria-current')).toBe('true');
    fireEvent.keyDown(dialog, { key: 'ArrowUp' });
    expect(rows[0]?.getAttribute('aria-current')).toBe('true');

    fireEvent.keyDown(dialog, { key: 'Enter' });
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.keyDown(dialog, { key: 'Enter' });
    });
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('Esc cancels a pending confirmation before closing', async () => {
    await openPageWithVersions();
    const onClose = vi.fn();
    await act(async () => {
      render(createElement(HistoryModal, { open: true, onClose }));
    });
    await waitFor(() => {
      expect(screen.getAllByTestId(/^history-version-\d+$/)).toHaveLength(2);
    });
    fireEvent.keyDown(screen.getByTestId('history-modal'), { key: 'Enter' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('DB-04: renders snapshot content preview and updates on ArrowDown', async () => {
    await openPageWithVersions();
    const onClose = vi.fn();
    await act(async () => {
      render(createElement(HistoryModal, { open: true, onClose }));
    });
    await waitFor(() => {
      expect(screen.getByTestId('history-preview').textContent).toContain(
        'Second snapshot body',
      );
    });
    const preview = screen.getByTestId('history-preview');
    expect(preview.textContent).toContain('History page');
    expect(preview.textContent).toContain('int main() {}');
    expect(preview.textContent).toContain('0 ink');

    fireEvent.keyDown(screen.getByTestId('history-modal'), {
      key: 'ArrowDown',
    });
    await waitFor(() => {
      expect(screen.getByTestId('history-preview').textContent).toContain(
        'First snapshot body',
      );
    });
  });
});
