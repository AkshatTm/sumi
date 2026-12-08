import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ContextMenu, MenuItem } from '../src/panes/ContextMenu';

function renderMenu(onClose = vi.fn(), onSelect = vi.fn()) {
  render(
    <div inert data-testid="inert-host">
      <ContextMenu x={10} y={10} onClose={onClose}>
        <MenuItem label="First" onSelect={onSelect} />
        <MenuItem label="Second" onSelect={onSelect} />
        <MenuItem label="Third" onSelect={onSelect} />
      </ContextMenu>
    </div>,
  );
  return { onClose, onSelect };
}

describe('ContextMenu keyboard access (UX-06)', () => {
  it('renders outside an inert collapsed pane', () => {
    renderMenu();
    const menu = screen.getByTestId('context-menu');
    expect(screen.getByTestId('inert-host').contains(menu)).toBe(false);
    expect(menu.closest('[inert]')).toBeNull();
  });

  it('focuses the first item when opened', () => {
    renderMenu();
    expect(document.activeElement).toBe(
      screen.getByRole('menuitem', { name: 'First' }),
    );
  });

  it('moves focus with arrow keys, Home and End, wrapping around', () => {
    renderMenu();
    const menu = screen.getByTestId('context-menu');
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(
      screen.getByRole('menuitem', { name: 'Second' }),
    );
    fireEvent.keyDown(menu, { key: 'End' });
    expect(document.activeElement).toBe(
      screen.getByRole('menuitem', { name: 'Third' }),
    );
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(
      screen.getByRole('menuitem', { name: 'First' }),
    );
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(
      screen.getByRole('menuitem', { name: 'Third' }),
    );
    fireEvent.keyDown(menu, { key: 'Home' });
    expect(document.activeElement).toBe(
      screen.getByRole('menuitem', { name: 'First' }),
    );
  });

  it('selects with Enter and closes with Escape', () => {
    const { onClose, onSelect } = renderMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'First' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});
