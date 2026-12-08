import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { executeCommand, getCommandById } from '../src/app/commands';
import { resetMemoryIpcAdapter } from '../src/ipc/client';
import type { PageSummary } from '../src/ipc/types';
import { sortPages, useLayoutStore } from '../src/panes/layoutStore';
import { useEditorUiStore } from '../src/stores/editorUiStore';
import { useModeStore } from '../src/stores/modeStore';
import { usePageStore } from '../src/stores/pageStore';
import { useTreeStore } from '../src/stores/treeStore';

function runCommand(id: string): void {
  const command = getCommandById(id);
  expect(command).toBeDefined();
  executeCommand(id, {
    editor: null,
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
  });
}

function page(id: string, title: string, created: number, updated: number) {
  const summary: PageSummary = {
    id,
    sectionId: 's',
    title,
    sortKey: id,
    template: null,
    rev: 0,
    createdAt: created,
    updatedAt: updated,
  };
  return summary;
}

describe('three-pane layout', () => {
  beforeEach(() => {
    resetMemoryIpcAdapter();
    useEditorUiStore.getState().reset();
    useModeStore.getState().reset();
    useTreeStore.getState().reset();
    usePageStore.getState().reset();
    useLayoutStore.getState().reset();
  });

  afterEach(() => {
    resetMemoryIpcAdapter();
  });

  it('sorts pages by manual, created, modified and title', () => {
    const pages = [
      page('a', 'Zebra', 1, 30),
      page('b', 'Apple', 3, 10),
      page('c', '', 2, 20),
    ];
    const ids = (sort: Parameters<typeof sortPages>[1]) =>
      sortPages(pages, sort).map((p) => p.id);
    expect(ids('manual')).toEqual(['a', 'b', 'c']);
    expect(ids('created')).toEqual(['b', 'c', 'a']);
    expect(ids('modified')).toEqual(['a', 'c', 'b']);
    expect(ids('title')).toEqual(['b', 'c', 'a']);
  });

  it('collapses panes through the toggle commands', async () => {
    await act(async () => {
      render(createElement(App));
    });
    await waitFor(() => {
      expect(screen.getByTestId('register-page-sheet')).toBeTruthy();
    });

    expect(screen.getByTestId('sidebar').getAttribute('data-collapsed')).toBe(
      'false',
    );
    act(() => runCommand('view.toggleSidebar'));
    const sidebar = screen.getByTestId('sidebar');
    expect(sidebar.getAttribute('data-collapsed')).toBe('true');
    expect(sidebar.style.width).toBe('0px');

    act(() => runCommand('view.togglePageList'));
    const list = screen.getByTestId('page-list-pane');
    expect(list.getAttribute('data-collapsed')).toBe('true');
    expect(list.style.width).toBe('0px');
    act(() => runCommand('view.togglePageList'));
    expect(list.getAttribute('data-collapsed')).toBe('false');
  });

  it('reorders the page list with the sort control', async () => {
    await act(async () => {
      render(createElement(App));
    });
    await waitFor(() => {
      expect(screen.getByTestId('register-page-sheet')).toBeTruthy();
    });
    const sectionId = usePageStore.getState().activePage?.sectionId ?? '';
    await act(async () => {
      await useTreeStore.getState().createPage(sectionId, 'Alpha');
    });
    await act(async () => {
      fireEvent.change(screen.getByTestId('page-sort-select'), {
        target: { value: 'title' },
      });
    });
    const titles = screen
      .getAllByTestId(/^tree-select-page-/)
      .map((node) => node.textContent);
    expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b)));
  });

  it('applies rule style commands to the page sheet', async () => {
    await act(async () => {
      render(createElement(App));
    });
    await waitFor(() => {
      expect(screen.getByTestId('register-page-sheet')).toBeTruthy();
    });
    const sheet = screen.getByTestId('register-page-sheet');
    expect(sheet.getAttribute('data-rule-style')).toBe('wide');

    await act(async () => runCommand('page.ruleCollege'));
    expect(sheet.getAttribute('data-rule-style')).toBe('college');
    expect(sheet.getAttribute('data-rule-spacing')).toBe('24');

    await act(async () => runCommand('page.ruleNone'));
    expect(sheet.getAttribute('data-rule-style')).toBe('none');
    expect(
      screen.getByTestId('register-ruled-body').style.backgroundImage,
    ).toBe('none');
  });

  it('shows the created date and time in the page header and a title bar', async () => {
    await act(async () => {
      render(createElement(App));
    });
    await waitFor(() => {
      expect(screen.getByTestId('page-date').textContent).toMatch(
        /\d{4} {6}\d{1,2}:\d{2} [AP]M$/,
      );
    });
    expect(screen.getByTestId('title-bar')).toBeTruthy();
    fireEvent.click(screen.getByTestId('titlebar-search'));
    expect(useEditorUiStore.getState().searchModalOpen).toBe(true);
  });

  it('sets a section colour from the context menu', async () => {
    await act(async () => {
      render(createElement(App));
    });
    await waitFor(() => {
      expect(screen.getByTestId('register-page-sheet')).toBeTruthy();
    });
    const sectionId = usePageStore.getState().activePage?.sectionId ?? '';
    fireEvent.contextMenu(screen.getByTestId(`section-row-${sectionId}`));
    await act(async () => {
      fireEvent.click(screen.getByTestId('section-color-option-6EA8FE'));
    });
    expect(useLayoutStore.getState().sectionColors[sectionId]).toBe('#6EA8FE');
  });
});
