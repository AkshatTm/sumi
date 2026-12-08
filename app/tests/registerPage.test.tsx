import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import {
  createMemoryIpcAdapter,
  getPage,
  resetMemoryIpcAdapter,
  setIpcAdapter,
} from '../src/ipc/client';
import { useEditorUiStore } from '../src/stores/editorUiStore';
import { useModeStore } from '../src/stores/modeStore';
import { usePageStore } from '../src/stores/pageStore';
import { useSizeStore } from '../src/stores/sizeStore';
import { useTreeStore } from '../src/stores/treeStore';

describe('RegisterPage and Phase 1 shell', () => {
  beforeEach(() => {
    resetMemoryIpcAdapter();
    useEditorUiStore.getState().reset();
    useModeStore.getState().reset();
    useSizeStore.getState().reset();
    useTreeStore.getState().reset();
    usePageStore.getState().reset();
  });

  afterEach(() => {
    vi.useRealTimers();
    resetMemoryIpcAdapter();
  });

  it('PG-01, PG-02, PG-04: renders 760px register page with margin, rules, auto title+date, and per-notebook rule spacing', async () => {
    await act(async () => {
      render(createElement(App));
    });

    await waitFor(() => {
      expect(screen.getByTestId('register-page-sheet')).toBeTruthy();
    });

    const sheet = screen.getByTestId('register-page-sheet');
    expect(sheet.style.width).toBe('760px');
    expect(sheet.style.getPropertyValue('--rule-spacing')).toBe('28px');
    expect(screen.getByTestId('register-margin-line')).toBeTruthy();

    const ruledBody = screen.getByTestId('register-ruled-body');
    expect(ruledBody.style.backgroundImage).toContain(
      'repeating-linear-gradient',
    );

    const titleInput = screen.getByTestId(
      'page-title-input',
    ) as HTMLInputElement;
    expect(titleInput.value).toBe('Quick Sort');
    expect(screen.getByTestId('page-date').textContent).toMatch(
      /^[A-Z][a-z]+, [A-Z][a-z]+ \d{1,2}, \d{4} {6}\d{1,2}:\d{2} [AP]M$/,
    );

    const spacingSelect = screen.getByTestId(
      'rule-spacing-select',
    ) as HTMLSelectElement;
    expect(spacingSelect.value).toBe('28');

    await act(async () => {
      fireEvent.change(spacingSelect, { target: { value: '32' } });
    });

    await waitFor(() => {
      expect(sheet.style.getPropertyValue('--rule-spacing')).toBe('32px');
    });

    let rustPageId = '';
    await act(async () => {
      const nb2 = await useTreeStore
        .getState()
        .createNotebook('Rust', { ruleSpacing: 24 });
      const sec2 = await useTreeStore
        .getState()
        .createSection(nb2, 'Lifetimes');
      rustPageId = await useTreeStore.getState().createPage(sec2, 'Borrowing');
      await usePageStore.getState().openPage(rustPageId);
    });

    await waitFor(() => {
      expect(
        screen
          .getByTestId('register-page-sheet')
          .style.getPropertyValue('--rule-spacing'),
      ).toBe('24px');
    });

    const dsaPageId =
      useTreeStore.getState().notebooks[0]?.sections[0]?.pages[0]?.id;
    expect(dsaPageId).toBeDefined();
    await act(async () => {
      await usePageStore.getState().openPage(dsaPageId ?? null);
    });
    await waitFor(() => {
      expect(
        screen
          .getByTestId('register-page-sheet')
          .style.getPropertyValue('--rule-spacing'),
      ).toBe('32px');
    });
  });

  it('shows exact empty state and supports Ctrl+N, Ctrl+Tab, Ctrl+Shift+S, F11, zoom, Ctrl+S, and Ctrl+Q blocked', async () => {
    resetMemoryIpcAdapter({ empty: true });

    await act(async () => {
      render(createElement(App));
    });

    await waitFor(() => {
      expect(screen.getByTestId('empty-page-state').textContent).toBe(
        'Press Ctrl+N for a new page, or Ctrl+Shift+N for a template.',
      );
    });

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'n',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    await waitFor(() => {
      expect(screen.getByTestId('register-page-sheet')).toBeTruthy();
      expect(useTreeStore.getState().getFlatPageOrder()).toHaveLength(1);
    });
    const firstId = usePageStore.getState().activePage?.id ?? '';

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'n',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    await waitFor(() => {
      expect(useTreeStore.getState().getFlatPageOrder()).toHaveLength(2);
    });
    const secondId = usePageStore.getState().activePage?.id ?? '';
    expect(secondId).not.toBe(firstId);

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Tab',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await waitFor(() => {
      expect(usePageStore.getState().activePage?.id).toBe(firstId);
    });

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Tab',
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await waitFor(() => {
      expect(usePageStore.getState().activePage?.id).toBe(secondId);
    });

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'S',
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(screen.getByTestId('sidebar').getAttribute('data-collapsed')).toBe(
      'true',
    );

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'S',
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(screen.getByTestId('sidebar').getAttribute('data-collapsed')).toBe(
      'false',
    );

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'F11',
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(screen.getByTestId('sidebar').getAttribute('data-collapsed')).toBe(
      'true',
    );
    expect(screen.getByTestId('register-page-sheet')).toBeTruthy();

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'F11',
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(screen.getByTestId('sidebar').getAttribute('data-collapsed')).toBe(
      'false',
    );

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: '=',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(usePageStore.getState().zoom).toBe(1.1);
    expect(screen.getByTestId('register-page-sheet').style.transform).toBe(
      'scale(1.1)',
    );

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: '0',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(usePageStore.getState().zoom).toBe(1);

    act(() => {
      window.dispatchEvent(
        new WheelEvent('wheel', {
          ctrlKey: true,
          deltaY: -100,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(usePageStore.getState().zoom).toBe(1.1);

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: '-',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(usePageStore.getState().zoom).toBe(1);

    await waitFor(() => {
      expect(useEditorUiStore.getState().activeEditor).not.toBeNull();
    });

    act(() => {
      useEditorUiStore
        .getState()
        .activeEditor?.commands.insertContent('Partition around pivot');
    });
    expect(screen.getByTestId('page-body-editor').textContent).toContain(
      'Partition around pivot',
    );

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 's',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    await waitFor(() => {
      expect(screen.getByTestId('checkpoint-banner').textContent).toContain(
        'Checkpoint saved',
      );
    });
    await waitFor(
      () => {
        expect(screen.queryByTestId('checkpoint-banner')).toBeNull();
      },
      { timeout: 4000 },
    );

    const persisted = await getPage(secondId);
    const parsedDoc = JSON.parse(persisted.docJson) as {
      type: string;
      content: Array<{
        type: string;
        attrs: { id: string; level: number };
        content: Array<{ type: string; text: string }>;
      }>;
    };
    expect(parsedDoc.type).toBe('doc');
    expect(parsedDoc.content[0]?.type).toBe('paragraph');
    expect(parsedDoc.content[0]?.attrs.level).toBe(1);
    expect(parsedDoc.content[0]?.content[0]?.text).toBe(
      'Partition around pivot',
    );

    const ctrlQ = new KeyboardEvent('keydown', {
      key: 'q',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(ctrlQ);
    expect(ctrlQ.defaultPrevented).toBe(true);
  });

  it('surfaces DB integrity warning banner and triggers Restore Latest Backup', async () => {
    const base = createMemoryIpcAdapter();
    let corrupted = true;
    setIpcAdapter({
      ...base,
      getDbStatus: async () => ({
        dbPath: 'C:\\LocalNotes\\sumi.db',
        integrityOk: !corrupted,
        lastBackupPath: 'C:\\LocalNotes\\backups\\sumi-2026-12-08.db',
        lastBackupAt: Date.now(),
        backupCount: 1,
      }),
      restoreLatestBackup: async () => {
        corrupted = false;
        return {
          dbPath: 'C:\\LocalNotes\\sumi.db',
          integrityOk: true,
          lastBackupPath: 'C:\\LocalNotes\\backups\\sumi-2026-12-08.db',
          lastBackupAt: Date.now(),
          backupCount: 1,
        };
      },
    });

    await act(async () => {
      render(createElement(App));
    });

    await waitFor(() => {
      expect(screen.getByTestId('db-integrity-banner')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('restore-backup-btn'));
    });

    await waitFor(() => {
      expect(screen.queryByTestId('db-integrity-banner')).toBeNull();
      expect(screen.getByTestId('checkpoint-banner').textContent).toContain(
        'Restored latest database backup',
      );
    });
  });
});
