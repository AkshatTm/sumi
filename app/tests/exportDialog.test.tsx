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

const invokeMock = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

vi.mock('@tauri-apps/api/path', () => ({
  documentDir: vi.fn(async () => 'C:\\Exports'),
}));

vi.mock('@tauri-apps/plugin-dialog', () => ({
  open: vi.fn(async () => null),
}));

import { ExportDialog } from '../src/components/ExportDialog';

describe('ExportDialog (DB-07)', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    invokeMock.mockResolvedValue('C:\\Exports\\Notebook.pdf');
  });

  afterEach(() => {
    cleanup();
  });

  it('allows Whole notebook with PDF selected and invokes export_notebook_pdf', async () => {
    await act(async () => {
      render(
        createElement(ExportDialog, {
          open: true,
          onClose: () => undefined,
          pageId: 'page-1',
          notebookId: 'nb-1',
        }),
      );
    });

    await waitFor(() => {
      expect(
        (screen.getByTestId('export-dest-input') as HTMLInputElement).value,
      ).toBe('C:\\Exports');
    });

    fireEvent.click(screen.getByTestId('export-format-pdf'));
    const notebookBtn = screen.getByTestId(
      'export-scope-notebook',
    ) as HTMLButtonElement;
    expect(notebookBtn.disabled).toBe(false);
    expect(screen.queryByText('PDF exports one page')).toBeNull();

    fireEvent.click(notebookBtn);
    expect(notebookBtn.getAttribute('aria-pressed')).toBe('true');

    await act(async () => {
      fireEvent.click(screen.getByTestId('export-run-btn'));
    });

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith('export_notebook_pdf', {
        notebookId: 'nb-1',
        destDir: 'C:\\Exports',
      });
    });
    expect(screen.getByTestId('export-result').textContent).toContain(
      'C:\\Exports\\Notebook.pdf',
    );
  });
});
