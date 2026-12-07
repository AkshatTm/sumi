import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  classifyPointerEvent,
  InputRouter,
  type InputRouterCallbacks,
} from '../src/input/inputRouter';
import { type InputMode, useModeStore } from '../src/stores/modeStore';
import {
  createSyntheticPointerEvent,
  dispatchPointerWithCompatClick,
} from './helpers/pointerEvents';

describe('classifyPointerEvent', () => {
  it('routes pen hover when buttons === 0 inside strip', () => {
    const result = classifyPointerEvent(
      { type: 'pointermove', pointerType: 'pen', buttons: 0, altKey: false },
      { mode: 'write', f13Held: false },
      true,
    );

    expect(result).toEqual({
      isPen: true,
      action: 'hover',
      effectiveMode: 'write',
      preventDefault: true,
      stopPropagation: true,
      notifyPenNotDetected: false,
      insideWritingStrip: true,
    });
  });

  it('prioritizes lasso for buttons & 2 or F13 held', () => {
    const barrel = classifyPointerEvent(
      { type: 'pointermove', pointerType: 'pen', buttons: 3, altKey: false },
      { mode: 'write', f13Held: false },
      true,
    );
    expect(barrel.effectiveMode).toBe('lasso');
    expect(barrel.action).toBe('move');

    const f13 = classifyPointerEvent(
      { type: 'pointerdown', pointerType: 'pen', buttons: 1, altKey: false },
      { mode: 'draw', f13Held: true },
      false,
    );
    expect(f13.effectiveMode).toBe('lasso');
    expect(f13.action).toBe('start');
  });

  it('routes Alt held or erase mode to erase', () => {
    const altErase = classifyPointerEvent(
      { type: 'pointermove', pointerType: 'pen', buttons: 1, altKey: true },
      { mode: 'write', f13Held: false },
      true,
    );
    expect(altErase.effectiveMode).toBe('erase');
    expect(altErase.action).toBe('move');

    const modeErase = classifyPointerEvent(
      { type: 'pointermove', pointerType: 'pen', buttons: 0, altKey: false },
      { mode: 'erase', f13Held: false },
      true,
    );
    expect(modeErase.effectiveMode).toBe('erase');
    expect(modeErase.action).toBe('hover');
  });

  it('passes mouse and touch through and flags mouse down inside strip', () => {
    const mouseInStrip = classifyPointerEvent(
      { type: 'pointerdown', pointerType: 'mouse', buttons: 1, altKey: false },
      { mode: 'write', f13Held: false },
      true,
    );
    expect(mouseInStrip).toEqual({
      isPen: false,
      action: 'passthrough',
      effectiveMode: 'passthrough',
      preventDefault: false,
      stopPropagation: false,
      notifyPenNotDetected: true,
      insideWritingStrip: true,
    });

    const touchOutside = classifyPointerEvent(
      { type: 'pointerdown', pointerType: 'touch', buttons: 1, altKey: false },
      { mode: 'write', f13Held: false },
      false,
    );
    expect(touchOutside.preventDefault).toBe(false);
    expect(touchOutside.stopPropagation).toBe(false);
    expect(touchOutside.notifyPenNotDetected).toBe(false);
  });
});

describe('InputRouter integration', () => {
  let button: HTMLButtonElement;
  let input: HTMLInputElement;
  let strip: HTMLDivElement;
  let router: InputRouter | null = null;

  beforeEach(() => {
    useModeStore.getState().reset();
    document.body.innerHTML = '';

    button = document.createElement('button');
    button.textContent = 'Click Target';

    input = document.createElement('input');
    input.type = 'text';
    input.value = 'abc';

    strip = document.createElement('div');
    strip.dataset.writingStrip = 'true';

    document.body.append(button, input, strip);
  });

  afterEach(() => {
    router?.detach();
    router = null;
    document.body.innerHTML = '';
  });

  function mountRouter(
    overrides: Partial<InputRouterCallbacks> = {},
    initialMode: InputMode = 'write',
  ): {
    router: InputRouter;
    setMode: (next: InputMode) => void;
  } {
    let currentMode = initialMode;
    const instance = new InputRouter({
      getMode: () => currentMode,
      ...overrides,
    });
    instance.attach();
    router = instance;
    return {
      router: instance,
      setMode: (next) => {
        currentMode = next;
      },
    };
  }

  it('IN-01: pen events over button, input, and strip never click, focus, move caret, or open contextmenu', () => {
    const buttonPointerDown = vi.fn();
    const buttonClick = vi.fn();
    const inputPointerDown = vi.fn();
    const inputFocus = vi.fn();
    const contextMenuHandler = vi.fn();
    const onStrokeStart = vi.fn();

    button.addEventListener('pointerdown', buttonPointerDown);
    button.addEventListener('click', buttonClick);
    input.addEventListener('pointerdown', inputPointerDown);
    input.addEventListener('focus', inputFocus);
    document.addEventListener('contextmenu', contextMenuHandler);

    mountRouter({ onStrokeStart });

    const penOverButton = createSyntheticPointerEvent('pointerdown', {
      pointerType: 'pen',
      buttons: 1,
      pressure: 0.6,
      clientX: 20,
      clientY: 20,
    });
    const buttonDispatch = dispatchPointerWithCompatClick(
      button,
      penOverButton,
      buttonClick,
    );
    expect(buttonDispatch.pointerDownCancelled).toBe(true);
    expect(buttonDispatch.compatClickFired).toBe(false);
    expect(buttonPointerDown).not.toHaveBeenCalled();
    expect(buttonClick).not.toHaveBeenCalled();
    expect(onStrokeStart).not.toHaveBeenCalled();

    const penOverInput = createSyntheticPointerEvent('pointerdown', {
      pointerType: 'pen',
      buttons: 1,
      pressure: 0.7,
      clientX: 40,
      clientY: 40,
    });
    const inputDispatch = dispatchPointerWithCompatClick(input, penOverInput);
    expect(inputDispatch.pointerDownCancelled).toBe(true);
    expect(inputPointerDown).not.toHaveBeenCalled();
    expect(inputFocus).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(input);

    const penContext = createSyntheticPointerEvent('contextmenu', {
      pointerType: 'pen',
      buttons: 2,
      clientX: 50,
      clientY: 50,
    });
    strip.dispatchEvent(penContext);
    expect(penContext.defaultPrevented).toBe(true);
    expect(contextMenuHandler).not.toHaveBeenCalled();

    const legacyPenContext = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
    });
    strip.dispatchEvent(legacyPenContext);
    expect(legacyPenContext.defaultPrevented).toBe(true);
    expect(contextMenuHandler).not.toHaveBeenCalled();

    document.removeEventListener('contextmenu', contextMenuHandler);
  });

  it('IN-02: mouse events pass through and click buttons and focus inputs', () => {
    const buttonClick = vi.fn();
    const inputFocus = vi.fn();
    const mouseContextHandler = vi.fn();

    button.addEventListener('click', buttonClick);
    input.addEventListener('focus', inputFocus);
    document.addEventListener('contextmenu', mouseContextHandler);

    mountRouter();

    const mouseOverButton = createSyntheticPointerEvent('pointerdown', {
      pointerType: 'mouse',
      buttons: 1,
      clientX: 15,
      clientY: 15,
    });
    const buttonResult = dispatchPointerWithCompatClick(
      button,
      mouseOverButton,
    );
    expect(buttonResult.pointerDownCancelled).toBe(false);
    expect(buttonResult.compatClickFired).toBe(true);
    expect(buttonClick).toHaveBeenCalledTimes(1);

    const mouseOverInput = createSyntheticPointerEvent('pointerdown', {
      pointerType: 'mouse',
      buttons: 1,
      clientX: 25,
      clientY: 25,
    });
    const inputResult = dispatchPointerWithCompatClick(input, mouseOverInput);
    expect(inputResult.pointerDownCancelled).toBe(false);
    expect(inputFocus).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(input);

    const mouseContext = createSyntheticPointerEvent('contextmenu', {
      pointerType: 'mouse',
      buttons: 2,
    });
    button.dispatchEvent(mouseContext);
    expect(mouseContext.defaultPrevented).toBe(false);
    expect(mouseContextHandler).toHaveBeenCalledTimes(1);

    document.removeEventListener('contextmenu', mouseContextHandler);
  });

  it('IN-04: buttons & 2 and F13 hold route pen drag to lasso callbacks', () => {
    const onLassoStart = vi.fn();
    const onLassoMove = vi.fn();
    const onLassoEnd = vi.fn();
    const onLassoHoldChange = vi.fn();

    mountRouter({
      onLassoStart,
      onLassoMove,
      onLassoEnd,
      onLassoHoldChange,
    });

    strip.dispatchEvent(
      createSyntheticPointerEvent('pointerdown', {
        pointerType: 'pen',
        buttons: 2,
        clientX: 100,
        clientY: 120,
      }),
    );
    strip.dispatchEvent(
      createSyntheticPointerEvent('pointermove', {
        pointerType: 'pen',
        buttons: 2,
        clientX: 125,
        clientY: 135,
      }),
    );
    strip.dispatchEvent(
      createSyntheticPointerEvent('pointerup', {
        pointerType: 'pen',
        buttons: 0,
        clientX: 125,
        clientY: 135,
      }),
    );

    expect(onLassoHoldChange).toHaveBeenCalledWith(true);
    expect(onLassoStart).toHaveBeenCalledWith(100, 120, expect.any(Number));
    expect(onLassoMove).toHaveBeenCalledWith(125, 135, expect.any(Number));
    expect(onLassoEnd).toHaveBeenCalledTimes(1);
    expect(onLassoHoldChange).toHaveBeenLastCalledWith(false);

    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'F13',
        bubbles: true,
        cancelable: true,
      }),
    );
    strip.dispatchEvent(
      createSyntheticPointerEvent('pointerdown', {
        pointerType: 'pen',
        buttons: 1,
        clientX: 200,
        clientY: 210,
      }),
    );
    strip.dispatchEvent(
      createSyntheticPointerEvent('pointerup', {
        pointerType: 'pen',
        buttons: 0,
        clientX: 210,
        clientY: 220,
      }),
    );
    window.dispatchEvent(
      new KeyboardEvent('keyup', {
        key: 'F13',
        bubbles: true,
        cancelable: true,
      }),
    );

    expect(onLassoStart).toHaveBeenCalledTimes(2);
    expect(onLassoEnd).toHaveBeenCalledTimes(2);
  });

  it('ER-01: Alt held or erase mode routes pen drag to eraser callbacks', () => {
    const onEraseStart = vi.fn();
    const onEraseMove = vi.fn();
    const onEraseEnd = vi.fn();

    const { setMode } = mountRouter({
      onEraseStart,
      onEraseMove,
      onEraseEnd,
    });

    strip.dispatchEvent(
      createSyntheticPointerEvent('pointerdown', {
        pointerType: 'pen',
        buttons: 1,
        altKey: true,
        clientX: 30,
        clientY: 40,
      }),
    );
    strip.dispatchEvent(
      createSyntheticPointerEvent('pointermove', {
        pointerType: 'pen',
        buttons: 1,
        altKey: true,
        clientX: 35,
        clientY: 45,
      }),
    );
    strip.dispatchEvent(
      createSyntheticPointerEvent('pointerup', {
        pointerType: 'pen',
        buttons: 0,
        altKey: true,
        clientX: 35,
        clientY: 45,
      }),
    );

    expect(onEraseStart).toHaveBeenCalledTimes(1);
    expect(onEraseMove).toHaveBeenCalledTimes(1);
    expect(onEraseEnd).toHaveBeenCalledTimes(1);

    setMode('erase');
    strip.dispatchEvent(
      createSyntheticPointerEvent('pointerdown', {
        pointerType: 'pen',
        buttons: 1,
        clientX: 60,
        clientY: 70,
      }),
    );
    strip.dispatchEvent(
      createSyntheticPointerEvent('pointerup', {
        pointerType: 'pen',
        buttons: 0,
        clientX: 60,
        clientY: 70,
      }),
    );
    expect(onEraseStart).toHaveBeenCalledTimes(2);
    expect(onEraseEnd).toHaveBeenCalledTimes(2);
  });

  it('IN-06: mouse pointerdown inside writing strip triggers onPenNotDetected while passing through', () => {
    const onPenNotDetected = vi.fn();
    mountRouter({ onPenNotDetected });

    const mouseInStrip = createSyntheticPointerEvent('pointerdown', {
      pointerType: 'mouse',
      buttons: 1,
      clientX: 80,
      clientY: 90,
    });
    strip.dispatchEvent(mouseInStrip);

    expect(onPenNotDetected).toHaveBeenCalledTimes(1);
    expect(mouseInStrip.defaultPrevented).toBe(false);

    const mouseOutside = createSyntheticPointerEvent('pointerdown', {
      pointerType: 'mouse',
      buttons: 1,
      clientX: 10,
      clientY: 10,
    });
    button.dispatchEvent(mouseOutside);
    expect(onPenNotDetected).toHaveBeenCalledTimes(1);
  });

  it('IN-07: pen hover routes coordinates and mode without triggering React or Zustand updates', () => {
    const onHover = vi.fn();
    const storeListener = vi.fn();
    const unsubscribe = useModeStore.subscribe(storeListener);

    const { setMode } = mountRouter({ onHover });

    strip.dispatchEvent(
      createSyntheticPointerEvent('pointermove', {
        pointerType: 'pen',
        buttons: 0,
        clientX: 111,
        clientY: 222,
      }),
    );
    expect(onHover).toHaveBeenLastCalledWith(111, 222, 'write');

    setMode('draw');
    strip.dispatchEvent(
      createSyntheticPointerEvent('pointermove', {
        pointerType: 'pen',
        buttons: 0,
        clientX: 133,
        clientY: 244,
      }),
    );
    expect(onHover).toHaveBeenLastCalledWith(133, 244, 'draw');

    strip.dispatchEvent(
      createSyntheticPointerEvent('pointermove', {
        pointerType: 'pen',
        buttons: 0,
        altKey: true,
        clientX: 155,
        clientY: 266,
      }),
    );
    expect(onHover).toHaveBeenLastCalledWith(155, 266, 'erase');

    expect(storeListener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('reads coalesced and predicted events safely and toggles perf overlay on Ctrl+Shift+F12', () => {
    const onStrokeMove = vi.fn();
    const onStrokePredicted = vi.fn();
    const onTogglePerfOverlay = vi.fn();

    mountRouter({
      onStrokeMove,
      onStrokePredicted,
      onTogglePerfOverlay,
    });

    strip.dispatchEvent(
      createSyntheticPointerEvent('pointerdown', {
        pointerType: 'pen',
        buttons: 1,
        clientX: 10,
        clientY: 10,
      }),
    );

    const c1 = createSyntheticPointerEvent('pointermove', {
      pointerType: 'pen',
      buttons: 1,
      pressure: 0.4,
      clientX: 12,
      clientY: 14,
    });
    const c2 = createSyntheticPointerEvent('pointermove', {
      pointerType: 'pen',
      buttons: 1,
      pressure: 0.6,
      clientX: 16,
      clientY: 18,
    });
    const p1 = createSyntheticPointerEvent('pointermove', {
      pointerType: 'pen',
      buttons: 1,
      clientX: 20,
      clientY: 22,
    });

    strip.dispatchEvent(
      createSyntheticPointerEvent('pointermove', {
        pointerType: 'pen',
        buttons: 1,
        clientX: 16,
        clientY: 18,
        coalescedEvents: [c1, c2],
        predictedEvents: [p1],
      }),
    );

    expect(onStrokeMove).toHaveBeenCalledTimes(2);
    expect(onStrokeMove).toHaveBeenNthCalledWith(
      1,
      12,
      14,
      expect.any(Number),
      'write',
      0.4,
    );
    expect(onStrokeMove).toHaveBeenNthCalledWith(
      2,
      16,
      18,
      expect.any(Number),
      'write',
      0.6,
    );
    expect(onStrokePredicted).toHaveBeenCalledTimes(1);
    expect(onStrokePredicted.mock.calls[0]?.[0]).toHaveLength(1);

    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'F12',
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(onTogglePerfOverlay).toHaveBeenCalledTimes(1);
  });

  it('NV-02, NV-03, NV-08, DB-03: handles Phase 1 keyboard shortcuts and Ctrl+wheel zoom while blocking Ctrl+Q', () => {
    const onQuickSwitcher = vi.fn();
    const onNewPage = vi.fn();
    const onNextPage = vi.fn();
    const onPrevPage = vi.fn();
    const onToggleSidebar = vi.fn();
    const onToggleFullPage = vi.fn();
    const onZoomIn = vi.fn();
    const onZoomOut = vi.fn();
    const onZoomReset = vi.fn();
    const onCheckpoint = vi.fn();

    mountRouter({
      onQuickSwitcher,
      onNewPage,
      onNextPage,
      onPrevPage,
      onToggleSidebar,
      onToggleFullPage,
      onZoomIn,
      onZoomOut,
      onZoomReset,
      onCheckpoint,
    });

    const ctrlQ = new KeyboardEvent('keydown', {
      key: 'q',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(ctrlQ);
    expect(ctrlQ.defaultPrevented).toBe(true);
    expect(onQuickSwitcher).toHaveBeenCalledTimes(1);

    const ctrlUpperQ = new KeyboardEvent('keydown', {
      key: 'Q',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(ctrlUpperQ);
    expect(ctrlUpperQ.defaultPrevented).toBe(true);

    const ctrlN = new KeyboardEvent('keydown', {
      key: 'n',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(ctrlN);
    expect(ctrlN.defaultPrevented).toBe(true);
    expect(onNewPage).toHaveBeenCalledTimes(1);

    const ctrlTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(ctrlTab);
    expect(ctrlTab.defaultPrevented).toBe(true);
    expect(onNextPage).toHaveBeenCalledTimes(1);

    const ctrlShiftTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(ctrlShiftTab);
    expect(ctrlShiftTab.defaultPrevented).toBe(true);
    expect(onPrevPage).toHaveBeenCalledTimes(1);

    const ctrlShiftS = new KeyboardEvent('keydown', {
      key: 'S',
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(ctrlShiftS);
    expect(ctrlShiftS.defaultPrevented).toBe(true);
    expect(onToggleSidebar).toHaveBeenCalledTimes(1);

    const ctrlS = new KeyboardEvent('keydown', {
      key: 's',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(ctrlS);
    expect(ctrlS.defaultPrevented).toBe(true);
    expect(onCheckpoint).toHaveBeenCalledTimes(1);

    const f11 = new KeyboardEvent('keydown', {
      key: 'F11',
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(f11);
    expect(f11.defaultPrevented).toBe(true);
    expect(onToggleFullPage).toHaveBeenCalledTimes(1);

    const ctrlEq = new KeyboardEvent('keydown', {
      key: '=',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    const ctrlPlus = new KeyboardEvent('keydown', {
      key: '+',
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    const ctrlMinus = new KeyboardEvent('keydown', {
      key: '-',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    const ctrlZero = new KeyboardEvent('keydown', {
      key: '0',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(ctrlEq);
    window.dispatchEvent(ctrlPlus);
    window.dispatchEvent(ctrlMinus);
    window.dispatchEvent(ctrlZero);
    expect(ctrlEq.defaultPrevented).toBe(true);
    expect(ctrlPlus.defaultPrevented).toBe(true);
    expect(ctrlMinus.defaultPrevented).toBe(true);
    expect(ctrlZero.defaultPrevented).toBe(true);
    expect(onZoomIn).toHaveBeenCalledTimes(2);
    expect(onZoomOut).toHaveBeenCalledTimes(1);
    expect(onZoomReset).toHaveBeenCalledTimes(1);

    const wheelIn = new WheelEvent('wheel', {
      ctrlKey: true,
      deltaY: -120,
      bubbles: true,
      cancelable: true,
    });
    const wheelOut = new WheelEvent('wheel', {
      ctrlKey: true,
      deltaY: 120,
      bubbles: true,
      cancelable: true,
    });
    const plainWheel = new WheelEvent('wheel', {
      ctrlKey: false,
      deltaY: 120,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(wheelIn);
    window.dispatchEvent(wheelOut);
    window.dispatchEvent(plainWheel);
    expect(wheelIn.defaultPrevented).toBe(true);
    expect(wheelOut.defaultPrevented).toBe(true);
    expect(plainWheel.defaultPrevented).toBe(false);
    expect(onZoomIn).toHaveBeenCalledTimes(3);
    expect(onZoomOut).toHaveBeenCalledTimes(2);
  });
});
