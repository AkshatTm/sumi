import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  COMMAND_REGISTRY,
  type CommandContext,
  getCommandById,
} from '../src/app/commands';
import keymapJson from '../src/app/keymap.default.json';
import { PenBar } from '../src/components/PenBar';
import {
  InputRouter,
  type InputRouterCallbacks,
} from '../src/input/inputRouter';
import { useModeStore } from '../src/stores/modeStore';
import { useSizeStore } from '../src/stores/sizeStore';
import {
  createSyntheticPointerEvent,
  dispatchPointerWithCompatClick,
} from './helpers/pointerEvents';

describe('PN-01 PN-02 PN-03 pens and modes', () => {
  let router: InputRouter | null = null;
  let button: HTMLButtonElement;
  let clock = 1000;

  beforeEach(() => {
    cleanup();
    useModeStore.getState().reset();
    useSizeStore.getState().reset();
    clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    document.body.innerHTML = '';
    button = document.createElement('button');
    document.body.append(button);
  });

  afterEach(() => {
    router?.detach();
    router = null;
    cleanup();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  function mountRouter(overrides: Partial<InputRouterCallbacks> = {}): void {
    router = new InputRouter({
      getMode: () => useModeStore.getState().mode,
      ...overrides,
    });
    router.attach();
  }

  function penTap(target: Element): {
    cancelled: boolean;
    clicked: boolean;
  } {
    const down = createSyntheticPointerEvent('pointerdown', {
      pointerType: 'pen',
      buttons: 1,
      clientX: 50,
      clientY: 50,
    });
    const click = vi.fn();
    const result = dispatchPointerWithCompatClick(target, down, click);
    clock += 80;
    target.dispatchEvent(
      createSyntheticPointerEvent('pointerup', {
        pointerType: 'pen',
        clientX: 50,
        clientY: 50,
      }),
    );
    return {
      cancelled: result.pointerDownCancelled,
      clicked: click.mock.calls.length > 0,
    };
  }

  it('PN-03: Write mode pen tap never clicks or focuses', () => {
    mountRouter();
    const result = penTap(button);
    expect(result.cancelled).toBe(true);
    expect(result.clicked).toBe(false);
    expect(document.activeElement).not.toBe(button);
  });

  it('PN-03: Hand mode pen tap clicks a button and focuses it', () => {
    useModeStore.getState().setHandMode(true);
    mountRouter();
    const result = penTap(button);
    expect(result.cancelled).toBe(false);
    expect(result.clicked).toBe(true);
    expect(document.activeElement).toBe(button);
  });

  it('PN-03: Hand mode never starts strokes', () => {
    useModeStore.getState().setHandMode(true);
    const onStrokeStart = vi.fn();
    mountRouter({ onStrokeStart });
    penTap(button);
    expect(onStrokeStart).not.toHaveBeenCalled();
  });

  it('PN-03: Hand mode pen drag pans the page', () => {
    useModeStore.getState().setHandMode(true);
    const onPanDelta = vi.fn();
    mountRouter({ onPanDelta });
    const down = createSyntheticPointerEvent('pointerdown', {
      pointerType: 'pen',
      buttons: 1,
      clientX: 100,
      clientY: 100,
    });
    button.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(false);
    clock += 40;
    button.dispatchEvent(
      createSyntheticPointerEvent('pointermove', {
        pointerType: 'pen',
        buttons: 1,
        clientX: 100,
        clientY: 70,
      }),
    );
    expect(onPanDelta).toHaveBeenCalledWith(0, 30);
    button.dispatchEvent(
      createSyntheticPointerEvent('pointerup', {
        pointerType: 'pen',
        clientX: 100,
        clientY: 70,
      }),
    );
  });

  it('PN-03: Hand mode press-and-hold then drag selects instead of panning', () => {
    useModeStore.getState().setHandMode(true);
    const onPanDelta = vi.fn();
    mountRouter({ onPanDelta });
    const down = createSyntheticPointerEvent('pointerdown', {
      pointerType: 'pen',
      buttons: 1,
      clientX: 100,
      clientY: 100,
    });
    button.dispatchEvent(down);
    clock += 450;
    const move = createSyntheticPointerEvent('pointermove', {
      pointerType: 'pen',
      buttons: 1,
      clientX: 160,
      clientY: 100,
    });
    button.dispatchEvent(move);
    expect(onPanDelta).not.toHaveBeenCalled();
    expect(move.defaultPrevented).toBe(false);
  });

  it('PN-03: mouse events are unaffected by Hand mode', () => {
    useModeStore.getState().setHandMode(true);
    const onPanDelta = vi.fn();
    mountRouter({ onPanDelta });
    const down = createSyntheticPointerEvent('pointerdown', {
      pointerType: 'mouse',
      buttons: 1,
      clientX: 10,
      clientY: 10,
    });
    button.dispatchEvent(down);
    button.dispatchEvent(
      createSyntheticPointerEvent('pointermove', {
        pointerType: 'mouse',
        buttons: 1,
        clientX: 10,
        clientY: 60,
      }),
    );
    expect(down.defaultPrevented).toBe(false);
    expect(onPanDelta).not.toHaveBeenCalled();
  });

  it('PN-03: eraser mode keeps IN-01 even when Hand mode is on', () => {
    useModeStore.getState().setHandMode(true);
    useModeStore.getState().setMode('erase');
    const onEraseStart = vi.fn();
    mountRouter({ onEraseStart });
    const down = createSyntheticPointerEvent('pointerdown', {
      pointerType: 'pen',
      buttons: 1,
      clientX: 5,
      clientY: 5,
    });
    button.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(onEraseStart).toHaveBeenCalledTimes(1);
  });

  it('PN-03: mode.toggleHand command flips Hand mode and has Ctrl+Shift+H', () => {
    expect(keymapJson['mode.toggleHand']).toBe('Ctrl+Shift+H');
    const command = getCommandById('mode.toggleHand');
    expect(command?.title).toBe('Toggle Hand Mode');
    expect(COMMAND_REGISTRY.some((c) => c.id === 'mode.toggleHand')).toBe(true);
    const ctx = { overlayOpen: false } as unknown as CommandContext;
    command?.run(ctx);
    expect(useModeStore.getState().handMode).toBe(true);
    command?.run(ctx);
    expect(useModeStore.getState().handMode).toBe(false);
  });

  it('PN-03: Ctrl+Shift+H through the router runs the toggle command', () => {
    mountRouter({
      onCommand: (id) => {
        const command = getCommandById(id);
        if (!command) {
          return false;
        }
        void command.run({ overlayOpen: false } as unknown as CommandContext);
        return true;
      },
    });
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'H',
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(useModeStore.getState().handMode).toBe(true);
  });

  it('PN-01: Alt+1..3 map to Pen, Red pen, Highlighter and Alt+4 is unbound', () => {
    expect(keymapJson['ink.colorWhite']).toBe('Alt+1');
    expect(keymapJson['ink.colorRed']).toBe('Alt+2');
    expect(keymapJson['ink.colorHighlight']).toBe('Alt+3');
    expect(Object.keys(keymapJson)).not.toContain('ink.colorBlue');
    expect(Object.values(keymapJson)).not.toContain('Alt+4');
  });

  it('PN-02: pen bar selects pens, eraser and mode through the stores', () => {
    const { getByTestId } = render(<PenBar />);
    const red = getByTestId('pen-bar-red');
    fireEvent.click(red);
    expect(useSizeStore.getState().color).toBe(2);
    expect(red.getAttribute('aria-pressed')).toBe('true');
    expect(getByTestId('pen-bar-pen').getAttribute('aria-pressed')).toBe(
      'false',
    );

    fireEvent.click(getByTestId('pen-bar-highlighter'));
    expect(useSizeStore.getState().color).toBe(3);

    fireEvent.click(getByTestId('pen-bar-eraser'));
    expect(useModeStore.getState().mode).toBe('erase');
    expect(getByTestId('pen-bar-eraser').getAttribute('aria-pressed')).toBe(
      'true',
    );

    fireEvent.click(getByTestId('pen-bar-pen'));
    expect(useModeStore.getState().mode).toBe('write');
    expect(useSizeStore.getState().color).toBe(0);

    fireEvent.click(getByTestId('pen-bar-hand'));
    expect(useModeStore.getState().handMode).toBe(true);
    expect(getByTestId('pen-bar-hand').getAttribute('aria-pressed')).toBe(
      'true',
    );
  });
});
