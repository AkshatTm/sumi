import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { COMMAND_REGISTRY } from '../src/app/commands';
import { SettingsModal } from '../src/components/SettingsModal';
import { getSettings, resetMemoryIpcAdapter } from '../src/ipc/client';
import { CheatSheet } from '../src/palette/CheatSheet';
import {
  formatShortcutLabel,
  getEffectiveKeymap,
  getRouterKeymap,
  KeymapConflictError,
  loadKeymap,
  rebindCommand,
  resetAllBindings,
  resetKeymapState,
} from '../src/settings/keymapStore';
import { useSettingsStore } from '../src/stores/settingsStore';

function shortcutOf(id: string): string | undefined {
  return COMMAND_REGISTRY.find((cmd) => cmd.id === id)?.shortcut;
}

const SLOW_MODAL_TEST_TIMEOUT_MS = 15000;

describe('NV-10 rebindable shortcuts and settings', () => {
  beforeEach(() => {
    resetMemoryIpcAdapter();
    resetKeymapState();
  });

  afterEach(() => {
    resetMemoryIpcAdapter();
    resetKeymapState();
  });

  it('rebinding changes the effective keymap and registry shortcut', async () => {
    await rebindCommand('nav.newPage', 'Ctrl+Alt+P');
    expect(getEffectiveKeymap()['nav.newPage']).toBe('Ctrl+Alt+P');
    expect(shortcutOf('nav.newPage')).toBe('Ctrl+Alt+P');
    await resetAllBindings();
    expect(shortcutOf('nav.newPage')).toBe('Ctrl+N');
  });

  it('detects conflicts and unbinds the other command only on confirm', async () => {
    await expect(rebindCommand('nav.newPage', 'Ctrl+F')).rejects.toBeInstanceOf(
      KeymapConflictError,
    );
    expect(shortcutOf('nav.newPage')).toBe('Ctrl+N');
    expect(shortcutOf('nav.findOnPage')).toBe('Ctrl+F');
    await rebindCommand('nav.newPage', 'ctrl+f', true);
    expect(shortcutOf('nav.newPage')).toBe('ctrl+f');
    expect(shortcutOf('nav.findOnPage')).toBe('');
  });

  it('round-trips overrides through setSetting and getSettings', async () => {
    await rebindCommand('view.zoomIn', 'Ctrl+Alt+Z');
    const stored = (await getSettings()).keymap;
    expect(JSON.parse(stored ?? '{}')).toEqual({ 'view.zoomIn': 'Ctrl+Alt+Z' });
    resetKeymapState();
    expect(shortcutOf('view.zoomIn')).toBe('Ctrl+=');
    await loadKeymap();
    expect(shortcutOf('view.zoomIn')).toBe('Ctrl+Alt+Z');
  });

  it('cheat sheet shows the new chord', async () => {
    await rebindCommand('view.zoomIn', 'Ctrl+Alt+Z');
    render(createElement(CheatSheet, { open: true }));
    expect(
      screen.getByTestId('cheat-sheet-item-view.zoomIn').textContent,
    ).toContain('Ctrl+Alt+Z');
  });

  it('settings.open is registered on Ctrl+,', () => {
    expect(shortcutOf('settings.open')).toBe('Ctrl+,');
  });

  it(
    'modal captures a chord, resolves conflicts, and cancels with Escape',
    async () => {
      await act(async () => {
        render(
          createElement(SettingsModal, {
            open: true,
            onClose: () => undefined,
            notebookId: null,
          }),
        );
      });
      fireEvent.click(screen.getByTestId('settings-rebind-nav.newPage'));
      expect(Object.keys(getRouterKeymap())).toHaveLength(0);
      fireEvent.keyDown(window, { key: 'Escape' });
      await waitFor(() =>
        expect(Object.keys(getRouterKeymap()).length).toBeGreaterThan(0),
      );
      expect(shortcutOf('nav.newPage')).toBe('Ctrl+N');

      fireEvent.click(screen.getByTestId('settings-rebind-nav.newPage'));
      fireEvent.keyDown(window, { key: 'f', ctrlKey: true });
      await waitFor(() => screen.getByTestId('settings-conflict'));
      expect(shortcutOf('nav.newPage')).toBe('Ctrl+N');
      fireEvent.click(screen.getByTestId('settings-conflict-confirm'));
      await waitFor(() => expect(shortcutOf('nav.newPage')).toBe('Ctrl+F'));
      expect(shortcutOf('nav.findOnPage')).toBe('');
    },
    SLOW_MODAL_TEST_TIMEOUT_MS,
  );

  it('modal closes on Escape and resets calibration key', async () => {
    let closed = false;
    await act(async () => {
      render(
        createElement(SettingsModal, {
          open: true,
          onClose: () => {
            closed = true;
          },
          notebookId: null,
        }),
      );
    });
    useSettingsStore.setState({
      calibration: { xHeight: 40, slantDeg: 3, wordGap: 20, samples: 5 },
    });
    fireEvent.click(screen.getByTestId('settings-reset-calibration'));
    await waitFor(() =>
      expect(useSettingsStore.getState().calibration.samples).toBe(0),
    );
    expect((await getSettings()).calibration).toBe('');
    fireEvent.keyDown(screen.getByTestId('settings-modal'), {
      key: 'Escape',
    });
    expect(closed).toBe(true);
  });

  it('formats friendly shortcut labels without changing canonical chords', () => {
    expect(formatShortcutLabel('')).toBe('');
    expect(formatShortcutLabel('Alt+ArrowLeft')).toBe('Alt+←');
    expect(formatShortcutLabel('Alt+ArrowRight')).toBe('Alt+→');
    expect(formatShortcutLabel('Alt+ArrowUp')).toBe('Alt+↑');
    expect(formatShortcutLabel('Alt+ArrowDown')).toBe('Alt+↓');
    expect(formatShortcutLabel('Escape')).toBe('Esc');
    expect(formatShortcutLabel('Ctrl+Backspace')).toBe('Ctrl+⌫');
    expect(formatShortcutLabel('Ctrl+Shift+Delete')).toBe('Ctrl+Shift+Del');
    expect(formatShortcutLabel('Ctrl+Enter')).toBe('Ctrl+↵');
    expect(formatShortcutLabel('Ctrl+Shift+A K')).toBe('Ctrl+Shift+A K');

    render(createElement(CheatSheet, { open: true }));
    expect(
      screen.getByTestId('cheat-sheet-item-nav.back').textContent,
    ).toContain('Alt+←');
    expect(
      screen.getByTestId('cheat-sheet-item-strip.clear').textContent,
    ).toContain('Esc');
  });
});
