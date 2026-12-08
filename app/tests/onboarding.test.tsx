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
import {
  getSettings,
  resetMemoryIpcAdapter,
  setSetting,
} from '../src/ipc/client';
import { rebindCommand, resetAllBindings } from '../src/settings/keymapStore';
import { useEditorUiStore } from '../src/stores/editorUiStore';
import { useModeStore } from '../src/stores/modeStore';
import { usePageStore } from '../src/stores/pageStore';
import { useScreensStore } from '../src/stores/screensStore';
import { useTreeStore } from '../src/stores/treeStore';

async function mountApp(): Promise<void> {
  await act(async () => {
    render(createElement(App));
  });
}

describe('first-run welcome tour', () => {
  beforeEach(() => {
    resetMemoryIpcAdapter();
    useEditorUiStore.getState().reset();
    useModeStore.getState().reset();
    useTreeStore.getState().reset();
    usePageStore.getState().reset();
    useScreensStore.getState().close();
  });

  afterEach(() => {
    useScreensStore.getState().close();
    resetMemoryIpcAdapter();
  });

  it('shows on first run', async () => {
    await setSetting('onboardingComplete', '');
    await mountApp();
    await waitFor(() => {
      expect(screen.getByTestId('welcome-dialog')).toBeTruthy();
    });
    expect(screen.getByTestId('welcome-dialog').style.width).toBe('560px');
    expect(screen.getByTestId('welcome-step-1')).toBeTruthy();
  });

  it('does not show when onboardingComplete is set', async () => {
    await mountApp();
    await waitFor(() => {
      expect(screen.getByTestId('page-body-editor')).toBeTruthy();
    });
    expect(screen.queryByTestId('welcome-dialog')).toBeNull();
  });

  it('navigates steps with Next and Back and finishes with Start writing', async () => {
    await setSetting('onboardingComplete', '');
    await mountApp();
    await waitFor(() => {
      expect(screen.getByTestId('welcome-dialog')).toBeTruthy();
    });
    const back = screen.getByTestId('welcome-back') as HTMLButtonElement;
    expect(back.disabled).toBe(true);

    for (let step = 2; step <= 6; step += 1) {
      act(() => {
        fireEvent.click(screen.getByTestId('welcome-next'));
      });
      expect(screen.getByTestId(`welcome-step-${step}`)).toBeTruthy();
    }
    expect(screen.queryByTestId('welcome-skip')).toBeNull();
    act(() => {
      fireEvent.click(screen.getByTestId('welcome-back'));
    });
    expect(screen.getByTestId('welcome-step-5')).toBeTruthy();
    act(() => {
      fireEvent.click(screen.getByTestId('welcome-next'));
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('welcome-next'));
    });
    await waitFor(() => {
      expect(screen.queryByTestId('welcome-dialog')).toBeNull();
    });
    expect((await getSettings()).onboardingComplete).toBe('1');
  });

  it('Skip and Escape persist completion', async () => {
    await setSetting('onboardingComplete', '');
    await mountApp();
    await waitFor(() => {
      expect(screen.getByTestId('welcome-dialog')).toBeTruthy();
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId('welcome-skip'));
    });
    await waitFor(() => {
      expect(screen.queryByTestId('welcome-dialog')).toBeNull();
    });
    expect((await getSettings()).onboardingComplete).toBe('1');

    await setSetting('onboardingComplete', '');
    act(() => {
      useScreensStore.getState().show('welcome');
    });
    await waitFor(() => {
      expect(screen.getByTestId('welcome-dialog')).toBeTruthy();
    });
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
    await waitFor(() => {
      expect(screen.queryByTestId('welcome-dialog')).toBeNull();
    });
    expect((await getSettings()).onboardingComplete).toBe('1');
  });

  it('shows the live chords from the command registry', async () => {
    await setSetting('onboardingComplete', '');
    await mountApp();
    await waitFor(() => {
      expect(screen.getByTestId('welcome-dialog')).toBeTruthy();
    });
    act(() => {
      fireEvent.click(screen.getByTestId('welcome-next'));
    });
    act(() => {
      fireEvent.click(screen.getByTestId('welcome-next'));
    });
    expect(screen.getByTestId('welcome-chord-hand').textContent).toContain(
      'Ctrl+Shift+H',
    );
    expect(screen.getByTestId('welcome-chord-pen1').textContent).toContain(
      'Alt+1',
    );
    expect(screen.getByTestId('welcome-chord-erase').textContent).toContain(
      'Ctrl+E',
    );
    expect(screen.getByTestId('welcome-chord-draw').textContent).toContain(
      'Ctrl+T',
    );

    await act(async () => {
      await rebindCommand('mode.toggleHand', 'Ctrl+Alt+J');
    });
    await waitFor(() => {
      expect(screen.getByTestId('welcome-chord-hand').textContent).toContain(
        'Ctrl+Alt+J',
      );
    });
    await act(async () => {
      await resetAllBindings();
    });
  });

  it('the palette command reopens the tour', async () => {
    await mountApp();
    await waitFor(() => {
      expect(screen.getByTestId('page-body-editor')).toBeTruthy();
    });
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: '`',
          code: 'Backquote',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await waitFor(() => {
      expect(screen.getByTestId('palette-item-help.welcome')).toBeTruthy();
    });
    act(() => {
      fireEvent.click(screen.getByTestId('palette-item-help.welcome'));
    });
    await waitFor(() => {
      expect(screen.getByTestId('welcome-dialog')).toBeTruthy();
    });
  });
});
