import defaultKeymapJson from '../app/keymap.default.json';
import {
  type EffectivePenMode,
  type InputMode,
  type PointerTelemetry,
  useModeStore,
} from '../stores/modeStore';

export type PointerAction =
  | 'start'
  | 'move'
  | 'end'
  | 'hover'
  | 'passthrough'
  | 'suppressed';

export interface ClassificationInput {
  type: string;
  pointerType: string;
  buttons: number;
  altKey: boolean;
}

export interface ClassificationState {
  mode: InputMode;
  f13Held: boolean;
  altHeld?: boolean | undefined;
  handMode?: boolean | undefined;
}

export interface PointerClassification {
  isPen: boolean;
  action: PointerAction;
  effectiveMode: EffectivePenMode | 'passthrough';
  preventDefault: boolean;
  stopPropagation: boolean;
  notifyPenNotDetected: boolean;
  insideWritingStrip: boolean;
}

export interface InputRouterCallbacks {
  getMode: () => InputMode;
  getHandMode?: (() => boolean) | undefined;
  onHover?:
    | ((x: number, y: number, effectiveMode: EffectivePenMode) => void)
    | undefined;
  onHoverLeave?: (() => void) | undefined;
  onStrokeStart?:
    | ((
        x: number,
        y: number,
        t: number,
        mode: 'write' | 'draw',
        pressure: number,
      ) => void)
    | undefined;
  onStrokeMove?:
    | ((
        x: number,
        y: number,
        t: number,
        mode: 'write' | 'draw',
        pressure: number,
      ) => void)
    | undefined;
  onStrokePredicted?:
    | ((predicted: readonly PointerEvent[], mode: 'write' | 'draw') => void)
    | undefined;
  onStrokeEnd?: ((mode: 'write' | 'draw') => void) | undefined;
  onLassoStart?: ((x: number, y: number, t: number) => void) | undefined;
  onLassoMove?: ((x: number, y: number, t: number) => void) | undefined;
  onLassoEnd?: (() => void) | undefined;
  onEraseStart?: ((x: number, y: number, t: number) => void) | undefined;
  onEraseMove?: ((x: number, y: number, t: number) => void) | undefined;
  onEraseEnd?: (() => void) | undefined;
  onLassoHoldChange?: ((active: boolean) => void) | undefined;
  onPenNotDetected?: (() => void) | undefined;
  onTogglePerfOverlay?: (() => void) | undefined;
  onToggleDrawMode?: (() => void) | undefined;
  onToggleEraseMode?: (() => void) | undefined;
  onToggleFullPage?: (() => void) | undefined;
  onToggleSidebar?: (() => void) | undefined;
  onNewPage?: (() => void) | undefined;
  onNextPage?: (() => void) | undefined;
  onPrevPage?: (() => void) | undefined;
  onZoomIn?: (() => void) | undefined;
  onZoomOut?: (() => void) | undefined;
  onZoomReset?: (() => void) | undefined;
  onCheckpoint?: (() => void) | undefined;
  onQuickSwitcher?: (() => void) | undefined;
  onCommand?: ((commandId: string) => boolean) | undefined;
  onChordStateChange?: ((chord: string | null) => void) | undefined;
  onCheatSheetChange?: ((visible: boolean) => void) | undefined;
  getKeymap?: (() => Readonly<Record<string, string>>) | undefined;
  onTelemetry?: ((telemetry: PointerTelemetry) => void) | undefined;
  onPointerLift?: ((telemetry: PointerTelemetry) => void) | undefined;
  onPenTargetChange?: ((insideWritingStrip: boolean) => void) | undefined;
  onStripKeyDown?: ((event: KeyboardEvent) => boolean) | undefined;
  onPenModifiers?: ((shiftKey: boolean, altKey: boolean) => void) | undefined;
  onPanDelta?: ((dx: number, dy: number) => void) | undefined;
}

interface ParsedChord {
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  key: string;
}

interface SingleBinding {
  commandId: string;
  chord: ParsedChord;
}

interface TwoStepBinding {
  commandId: string;
  prefixRaw: string;
  prefix: ParsedChord;
  secondKey: string;
}

const CHORD_TIMEOUT_MS = 2000;
const CHEAT_SHEET_HOLD_MS = 1000;
const HAND_MOVE_SLOP_PX = 6;
const HAND_HOLD_MS = 350;

type HandGesture = 'pending' | 'pan' | 'select';
const DEFAULT_KEYMAP: Readonly<Record<string, string>> = defaultKeymapJson;

function parseSingleChord(raw: string): ParsedChord | null {
  const parts = raw
    .split('+')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (parts.length === 0) {
    return null;
  }

  let ctrl = false;
  let shift = false;
  let alt = false;
  let key = '';

  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!part) {
      continue;
    }
    const lower = part.toLowerCase();
    if (i < parts.length - 1) {
      if (lower === 'ctrl' || lower === 'control' || lower === 'mod') {
        ctrl = true;
      } else if (lower === 'shift') {
        shift = true;
      } else if (lower === 'alt') {
        alt = true;
      }
    } else {
      key = lower;
    }
  }

  if (key.length === 0) {
    return null;
  }

  return { ctrl, shift, alt, key };
}

function compileKeymap(keymap: Readonly<Record<string, string>>): {
  single: SingleBinding[];
  twoStep: TwoStepBinding[];
} {
  const single: SingleBinding[] = [];
  const twoStep: TwoStepBinding[] = [];

  for (const [commandId, rawChord] of Object.entries(keymap)) {
    const segments = rawChord
      .split(/\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (segments.length === 1 && segments[0]) {
      const parsed = parseSingleChord(segments[0]);
      if (parsed) {
        single.push({ commandId, chord: parsed });
      }
    } else if (segments.length === 2 && segments[0] && segments[1]) {
      const prefix = parseSingleChord(segments[0]);
      if (prefix) {
        twoStep.push({
          commandId,
          prefixRaw: segments[0],
          prefix,
          secondKey: segments[1].toLowerCase(),
        });
      }
    }
  }

  return { single, twoStep };
}

function matchesChord(event: KeyboardEvent, chord: ParsedChord): boolean {
  const mod = event.ctrlKey || event.metaKey;
  if (chord.ctrl !== mod || chord.alt !== event.altKey) {
    return false;
  }

  const eventKeyLower = event.key.toLowerCase();

  if (chord.key === '=' && chord.ctrl && !chord.shift && !chord.alt) {
    return (!event.shiftKey && event.key === '=') || event.key === '+';
  }

  if (chord.key === '`' && chord.ctrl && !chord.shift && !chord.alt) {
    return !event.shiftKey && (event.key === '`' || event.code === 'Backquote');
  }

  if (chord.shift !== event.shiftKey) {
    return false;
  }

  return eventKeyLower === chord.key;
}

function isModifierOnlyKey(key: string): boolean {
  return (
    key === 'Shift' || key === 'Control' || key === 'Alt' || key === 'Meta'
  );
}

function resolveEffectivePenMode(
  event: ClassificationInput,
  state: ClassificationState,
): EffectivePenMode {
  if ((event.buttons & 2) !== 0 || state.f13Held) {
    return 'lasso';
  }
  if (event.altKey || state.altHeld || state.mode === 'erase') {
    return 'erase';
  }
  if (state.mode === 'draw') {
    return 'draw';
  }
  return 'write';
}

function resolvePenAction(
  eventType: string,
  buttons: number,
  effectiveMode: EffectivePenMode,
  insideWritingStrip: boolean,
): PointerAction {
  if (eventType === 'pointerup' || eventType === 'pointercancel') {
    return 'end';
  }
  if (eventType === 'pointerdown') {
    if (effectiveMode === 'write' && !insideWritingStrip) {
      return 'suppressed';
    }
    return 'start';
  }
  if (eventType === 'pointermove') {
    if (effectiveMode === 'write' && !insideWritingStrip) {
      return 'suppressed';
    }
    return buttons === 0 ? 'hover' : 'move';
  }
  return 'suppressed';
}

const RECENT_PEN_INPUT_MS = 1000;
const PEN_CLICK_EVENTS = ['click', 'auxclick', 'dblclick'] as const;

function pointerTypeOf(event: MouseEvent): string {
  if (!('pointerType' in event)) {
    return '';
  }
  return String(
    (event as unknown as { pointerType?: unknown }).pointerType ?? '',
  );
}

export function classifyPointerEvent(
  event: ClassificationInput,
  state: ClassificationState,
  insideWritingStrip: boolean,
): PointerClassification {
  if (event.pointerType === 'pen') {
    const effectiveMode = resolveEffectivePenMode(event, state);
    if (effectiveMode === 'write' && state.handMode === true) {
      return {
        isPen: true,
        action: 'passthrough',
        effectiveMode: 'passthrough',
        preventDefault: false,
        stopPropagation: false,
        notifyPenNotDetected: false,
        insideWritingStrip,
      };
    }
    const action = resolvePenAction(
      event.type,
      event.buttons,
      effectiveMode,
      insideWritingStrip,
    );
    return {
      isPen: true,
      action,
      effectiveMode,
      preventDefault: true,
      stopPropagation: true,
      notifyPenNotDetected: false,
      insideWritingStrip,
    };
  }

  return {
    isPen: false,
    action: 'passthrough',
    effectiveMode: 'passthrough',
    preventDefault: false,
    stopPropagation: false,
    notifyPenNotDetected:
      event.pointerType === 'mouse' &&
      event.type === 'pointerdown' &&
      insideWritingStrip,
    insideWritingStrip,
  };
}

function isTargetInsideWritingStrip(target: EventTarget | null): boolean {
  if (target instanceof Element) {
    return target.closest('[data-writing-strip="true"]') !== null;
  }
  return false;
}

export class InputRouter {
  private readonly callbacks: InputRouterCallbacks;
  private readonly targetWindow: Window;
  private attached = false;
  private f13Held = false;
  private altHeld = false;
  private barrelLassoHeld = false;
  private activePointerId: number | null = null;
  private activeStrokeMode: EffectivePenMode | null = null;
  private panPointerId: number | null = null;
  private panLastX = 0;
  private panLastY = 0;
  private handPointerId: number | null = null;
  private handGesture: HandGesture = 'pending';
  private handDownX = 0;
  private handDownY = 0;
  private handLastX = 0;
  private handLastY = 0;
  private handDownTime = 0;
  private hoveringInside = false;
  private lastInputWasPen = false;
  private lastPenTimestamp = 0;

  private pendingChord: string | null = null;
  private chordTimer: number | null = null;
  private ctrlHoldTimer: number | null = null;
  private cheatSheetVisible = false;

  private readonly telemetry: PointerTelemetry = {
    pointerType: 'none',
    eventType: 'none',
    buttons: 0,
    pressure: 0,
    x: 0,
    y: 0,
    coalescedCount: 0,
    predictedCount: 0,
    effectiveMode: 'write',
    timestamp: 0,
  };

  constructor(callbacks: InputRouterCallbacks, targetWindow: Window = window) {
    this.callbacks = callbacks;
    this.targetWindow = targetWindow;
  }

  attach(): void {
    if (this.attached) {
      return;
    }
    this.targetWindow.addEventListener('pointerdown', this.handlePointer, true);
    this.targetWindow.addEventListener('pointermove', this.handlePointer, true);
    this.targetWindow.addEventListener('pointerup', this.handlePointer, true);
    this.targetWindow.addEventListener(
      'pointercancel',
      this.handlePointer,
      true,
    );
    this.targetWindow.addEventListener(
      'contextmenu',
      this.handleContextMenu,
      true,
    );
    for (const type of PEN_CLICK_EVENTS) {
      this.targetWindow.addEventListener(type, this.handlePenClick, true);
    }
    this.targetWindow.addEventListener('keydown', this.handleKeyDown, true);
    this.targetWindow.addEventListener('keyup', this.handleKeyUp, true);
    this.targetWindow.addEventListener('wheel', this.handleWheel, {
      capture: true,
      passive: false,
    });
    this.targetWindow.addEventListener('blur', this.handleBlur);
    this.attached = true;
  }

  detach(): void {
    if (!this.attached) {
      return;
    }
    this.clearCtrlHoldTimer();
    this.clearPendingChord();
    this.setCheatSheetVisible(false);
    for (const type of PEN_CLICK_EVENTS) {
      this.targetWindow.removeEventListener(type, this.handlePenClick, true);
    }
    this.targetWindow.removeEventListener(
      'pointerdown',
      this.handlePointer,
      true,
    );
    this.targetWindow.removeEventListener(
      'pointermove',
      this.handlePointer,
      true,
    );
    this.targetWindow.removeEventListener(
      'pointerup',
      this.handlePointer,
      true,
    );
    this.targetWindow.removeEventListener(
      'pointercancel',
      this.handlePointer,
      true,
    );
    this.targetWindow.removeEventListener(
      'contextmenu',
      this.handleContextMenu,
      true,
    );
    this.targetWindow.removeEventListener('keydown', this.handleKeyDown, true);
    this.targetWindow.removeEventListener('keyup', this.handleKeyUp, true);
    this.targetWindow.removeEventListener('wheel', this.handleWheel, true);
    this.targetWindow.removeEventListener('blur', this.handleBlur);
    this.attached = false;
  }

  getState(): {
    f13Held: boolean;
    altHeld: boolean;
    activePointerId: number | null;
    activeStrokeMode: EffectivePenMode | null;
    pendingChord: string | null;
    cheatSheetVisible: boolean;
  } {
    return {
      f13Held: this.f13Held,
      altHeld: this.altHeld,
      activePointerId: this.activePointerId,
      activeStrokeMode: this.activeStrokeMode,
      pendingChord: this.pendingChord,
      cheatSheetVisible: this.cheatSheetVisible,
    };
  }

  private clearCtrlHoldTimer(): void {
    if (this.ctrlHoldTimer !== null) {
      this.targetWindow.clearTimeout(this.ctrlHoldTimer);
      this.ctrlHoldTimer = null;
    }
  }

  private setCheatSheetVisible(visible: boolean): void {
    if (this.cheatSheetVisible === visible) {
      return;
    }
    this.cheatSheetVisible = visible;
    this.callbacks.onCheatSheetChange?.(visible);
  }

  private clearPendingChord(): void {
    if (this.chordTimer !== null) {
      this.targetWindow.clearTimeout(this.chordTimer);
      this.chordTimer = null;
    }
    if (this.pendingChord !== null) {
      this.pendingChord = null;
      this.callbacks.onChordStateChange?.(null);
    }
  }

  private startPendingChord(prefix: string): void {
    if (this.chordTimer !== null) {
      this.targetWindow.clearTimeout(this.chordTimer);
    }
    this.pendingChord = prefix;
    this.callbacks.onChordStateChange?.(prefix);
    this.chordTimer = this.targetWindow.setTimeout(() => {
      this.chordTimer = null;
      this.pendingChord = null;
      this.callbacks.onChordStateChange?.(null);
    }, CHORD_TIMEOUT_MS);
  }

  private isLassoHeld(): boolean {
    return this.f13Held || this.barrelLassoHeld;
  }

  private setBarrelLasso(next: boolean): void {
    const wasHeld = this.isLassoHeld();
    this.barrelLassoHeld = next;
    const nowHeld = this.isLassoHeld();
    if (wasHeld !== nowHeld) {
      this.callbacks.onLassoHoldChange?.(nowHeld);
    }
  }

  private updateTelemetry(
    event: PointerEvent,
    effectiveMode: EffectivePenMode | 'passthrough',
    coalescedCount: number,
    predictedCount: number,
    now: number,
  ): void {
    this.telemetry.pointerType = event.pointerType;
    this.telemetry.eventType = event.type;
    this.telemetry.buttons = event.buttons;
    this.telemetry.pressure = event.pressure;
    this.telemetry.x = event.clientX;
    this.telemetry.y = event.clientY;
    this.telemetry.coalescedCount = coalescedCount;
    this.telemetry.predictedCount = predictedCount;
    this.telemetry.effectiveMode = effectiveMode;
    this.telemetry.timestamp = now;
    this.callbacks.onTelemetry?.(this.telemetry);
  }

  private readonly handlePointer = (event: PointerEvent): void => {
    const insideTarget = isTargetInsideWritingStrip(event.target);
    const continuingActiveStroke =
      event.pointerType === 'pen' &&
      this.activePointerId === event.pointerId &&
      this.activeStrokeMode !== null;

    const classification = classifyPointerEvent(
      event,
      {
        mode: this.callbacks.getMode(),
        f13Held: this.f13Held,
        altHeld: this.altHeld,
        handMode: !continuingActiveStroke && this.isHandMode(),
      },
      insideTarget || continuingActiveStroke,
    );

    if (classification.preventDefault) {
      event.preventDefault();
    }
    if (classification.stopPropagation) {
      event.stopPropagation();
    }

    const now = performance.now();

    if (!classification.isPen) {
      if (event.type === 'pointerdown') {
        this.lastInputWasPen = false;
      }
      if (classification.notifyPenNotDetected) {
        this.callbacks.onPenNotDetected?.();
      }
      this.updateTelemetry(event, 'passthrough', 0, 0, now);
      if (event.type === 'pointerdown') {
        this.callbacks.onPointerLift?.({ ...this.telemetry });
      }
      return;
    }

    if (classification.action === 'passthrough') {
      this.lastInputWasPen = false;
      this.handleHandPointer(event, now);
      return;
    }

    this.lastInputWasPen = true;
    this.lastPenTimestamp = now;
    this.callbacks.onPenModifiers?.(event.shiftKey, event.altKey);

    if (
      (event.buttons & 4) !== 0 &&
      (event.buttons & 2) === 0 &&
      (event.buttons & 1) === 0
    ) {
      if (event.type === 'pointerdown') {
        this.panPointerId = event.pointerId;
        this.panLastX = event.clientX;
        this.panLastY = event.clientY;
        return;
      }
      if (
        event.type === 'pointermove' &&
        this.panPointerId === event.pointerId
      ) {
        const dx = this.panLastX - event.clientX;
        const dy = this.panLastY - event.clientY;
        this.panLastX = event.clientX;
        this.panLastY = event.clientY;
        this.callbacks.onPanDelta?.(dx, dy);
        return;
      }
    }
    if (
      this.panPointerId === event.pointerId &&
      (event.type === 'pointerup' ||
        event.type === 'pointercancel' ||
        (event.buttons & 4) === 0)
    ) {
      this.panPointerId = null;
      if (event.type === 'pointerup' || event.type === 'pointercancel') {
        return;
      }
    }

    const effectiveMode = classification.effectiveMode as EffectivePenMode;
    const coalesced =
      typeof event.getCoalescedEvents === 'function'
        ? event.getCoalescedEvents()
        : null;
    const coalescedCount =
      coalesced !== null && coalesced.length > 0 ? coalesced.length : 1;
    const predicted =
      typeof event.getPredictedEvents === 'function'
        ? event.getPredictedEvents()
        : null;
    const predictedCount = predicted !== null ? predicted.length : 0;

    this.updateTelemetry(
      event,
      effectiveMode,
      coalescedCount,
      predictedCount,
      now,
    );

    if (classification.action === 'hover') {
      this.setBarrelLasso((event.buttons & 2) !== 0);
      this.hoveringInside = true;
      this.callbacks.onPenTargetChange?.(insideTarget);
      this.callbacks.onHover?.(event.clientX, event.clientY, effectiveMode);
      return;
    }

    if (classification.action === 'suppressed') {
      if (this.hoveringInside) {
        this.hoveringInside = false;
        this.callbacks.onHoverLeave?.();
      }
      return;
    }

    if (classification.action === 'start') {
      this.hoveringInside = false;
      this.activePointerId = event.pointerId;
      this.activeStrokeMode = effectiveMode;
      this.setBarrelLasso((event.buttons & 2) !== 0);
      this.callbacks.onPenTargetChange?.(insideTarget);

      if (effectiveMode === 'lasso') {
        this.callbacks.onLassoStart?.(event.clientX, event.clientY, now);
      } else if (effectiveMode === 'erase') {
        this.callbacks.onEraseStart?.(event.clientX, event.clientY, now);
      } else {
        this.callbacks.onStrokeStart?.(
          event.clientX,
          event.clientY,
          now,
          effectiveMode,
          event.pressure,
        );
      }
      return;
    }

    if (classification.action === 'move') {
      const modeToRoute = this.activeStrokeMode ?? effectiveMode;
      this.setBarrelLasso((event.buttons & 2) !== 0);

      if (this.activePointerId === null) {
        this.activePointerId = event.pointerId;
        this.activeStrokeMode = modeToRoute;
      }

      if (coalesced !== null && coalesced.length > 0) {
        for (let i = 0; i < coalesced.length; i += 1) {
          const sample = coalesced[i];
          if (sample === undefined) {
            continue;
          }
          const sampleTime = sample.timeStamp > 0 ? sample.timeStamp : now;
          this.dispatchMoveSample(
            sample.clientX,
            sample.clientY,
            sampleTime,
            sample.pressure,
            modeToRoute,
          );
        }
      } else {
        this.dispatchMoveSample(
          event.clientX,
          event.clientY,
          now,
          event.pressure,
          modeToRoute,
        );
      }

      if (
        predicted !== null &&
        (modeToRoute === 'write' || modeToRoute === 'draw')
      ) {
        this.callbacks.onStrokePredicted?.(predicted, modeToRoute);
      }
      return;
    }

    if (classification.action === 'end') {
      if (this.activePointerId === event.pointerId && this.activeStrokeMode) {
        const modeToEnd = this.activeStrokeMode;
        this.activePointerId = null;
        this.activeStrokeMode = null;
        if (modeToEnd === 'lasso') {
          this.callbacks.onLassoEnd?.();
        } else if (modeToEnd === 'erase') {
          this.callbacks.onEraseEnd?.();
        } else {
          this.callbacks.onStrokeEnd?.(modeToEnd);
        }
      }
      this.setBarrelLasso((event.buttons & 2) !== 0);
      this.callbacks.onPointerLift?.({ ...this.telemetry });
    }
  };

  private isHandMode(): boolean {
    return this.callbacks.getHandMode?.() ?? useModeStore.getState().handMode;
  }

  private handleHandPointer(event: PointerEvent, now: number): void {
    this.updateTelemetry(event, 'passthrough', 0, 0, now);
    if (this.hoveringInside) {
      this.hoveringInside = false;
      this.callbacks.onHoverLeave?.();
    }

    if (event.type === 'pointerdown') {
      this.handPointerId = event.pointerId;
      this.handGesture = 'pending';
      this.handDownX = event.clientX;
      this.handDownY = event.clientY;
      this.handLastX = event.clientX;
      this.handLastY = event.clientY;
      this.handDownTime = now;
      return;
    }

    if (this.handPointerId !== event.pointerId) {
      return;
    }

    if (event.type === 'pointerup' || event.type === 'pointercancel') {
      this.handPointerId = null;
      this.handGesture = 'pending';
      return;
    }

    if (event.type !== 'pointermove' || (event.buttons & 1) === 0) {
      return;
    }

    if (this.handGesture === 'pending') {
      const distance = Math.hypot(
        event.clientX - this.handDownX,
        event.clientY - this.handDownY,
      );
      if (distance < HAND_MOVE_SLOP_PX) {
        return;
      }
      this.handGesture =
        now - this.handDownTime >= HAND_HOLD_MS ? 'select' : 'pan';
    }

    if (this.handGesture === 'pan') {
      this.callbacks.onPanDelta?.(
        this.handLastX - event.clientX,
        this.handLastY - event.clientY,
      );
      this.handLastX = event.clientX;
      this.handLastY = event.clientY;
    }
  }

  private dispatchMoveSample(
    x: number,
    y: number,
    t: number,
    pressure: number,
    mode: EffectivePenMode,
  ): void {
    if (mode === 'lasso') {
      this.callbacks.onLassoMove?.(x, y, t);
    } else if (mode === 'erase') {
      this.callbacks.onEraseMove?.(x, y, t);
    } else {
      this.callbacks.onStrokeMove?.(x, y, t, mode, pressure);
    }
  }

  private recentPenInput(): boolean {
    return (
      this.activePointerId !== null ||
      (this.lastInputWasPen &&
        performance.now() - this.lastPenTimestamp < RECENT_PEN_INPUT_MS)
    );
  }

  private readonly handleContextMenu = (event: MouseEvent): void => {
    const pointerType = pointerTypeOf(event);
    const isPenContext =
      pointerType === 'pen' || (pointerType === '' && this.recentPenInput());

    if (isPenContext) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  private readonly handlePenClick = (event: MouseEvent): void => {
    const pointerType = pointerTypeOf(event);
    const keyboardActivated = pointerType === '' && event.detail === 0;
    const fromPen =
      pointerType === 'pen' ||
      (pointerType === '' && !keyboardActivated && this.recentPenInput());
    if (!fromPen || this.isHandMode()) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  private dispatchLegacyCallback(commandId: string): boolean {
    switch (commandId) {
      case 'nav.quickSwitcher':
        this.callbacks.onQuickSwitcher?.();
        return true;
      case 'nav.newPage':
        if (this.callbacks.onNewPage) {
          this.callbacks.onNewPage();
          return true;
        }
        return false;
      case 'nav.nextPage':
        if (this.callbacks.onNextPage) {
          this.callbacks.onNextPage();
          return true;
        }
        return false;
      case 'nav.prevPage':
        if (this.callbacks.onPrevPage) {
          this.callbacks.onPrevPage();
          return true;
        }
        return false;
      case 'view.toggleSidebar':
        if (this.callbacks.onToggleSidebar) {
          this.callbacks.onToggleSidebar();
          return true;
        }
        return false;
      case 'view.fullPage':
        if (this.callbacks.onToggleFullPage) {
          this.callbacks.onToggleFullPage();
          return true;
        }
        return false;
      case 'view.zoomIn':
        if (this.callbacks.onZoomIn) {
          this.callbacks.onZoomIn();
          return true;
        }
        return false;
      case 'view.zoomOut':
        if (this.callbacks.onZoomOut) {
          this.callbacks.onZoomOut();
          return true;
        }
        return false;
      case 'view.zoomReset':
        if (this.callbacks.onZoomReset) {
          this.callbacks.onZoomReset();
          return true;
        }
        return false;
      case 'view.perfOverlay':
        if (this.callbacks.onTogglePerfOverlay) {
          this.callbacks.onTogglePerfOverlay();
          return true;
        }
        return false;
      case 'page.checkpoint':
        if (this.callbacks.onCheckpoint) {
          this.callbacks.onCheckpoint();
          return true;
        }
        return false;
      case 'mode.toggleDraw':
        if (this.callbacks.onToggleDrawMode) {
          this.callbacks.onToggleDrawMode();
          return true;
        }
        return false;
      case 'mode.toggleErase':
        if (this.callbacks.onToggleEraseMode) {
          this.callbacks.onToggleEraseMode();
          return true;
        }
        return false;
      default:
        return false;
    }
  }

  private dispatchCommand(commandId: string, repeat: boolean): boolean {
    if (this.callbacks.onCommand) {
      if (repeat) {
        return commandId === 'nav.quickSwitcher';
      }
      return this.callbacks.onCommand(commandId);
    }
    if (repeat) {
      return commandId === 'nav.quickSwitcher';
    }
    return this.dispatchLegacyCallback(commandId);
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'F13') {
      event.preventDefault();
      const wasHeld = this.isLassoHeld();
      this.f13Held = true;
      const nowHeld = this.isLassoHeld();
      if (wasHeld !== nowHeld) {
        this.callbacks.onLassoHoldChange?.(nowHeld);
      }
      return;
    }

    if (event.key === 'Alt') {
      this.clearCtrlHoldTimer();
      this.setCheatSheetVisible(false);
      this.altHeld = true;
      return;
    }

    if (event.key === 'Control') {
      if (
        !event.altKey &&
        !event.shiftKey &&
        !event.metaKey &&
        !event.repeat &&
        this.ctrlHoldTimer === null &&
        !this.cheatSheetVisible
      ) {
        this.ctrlHoldTimer = this.targetWindow.setTimeout(() => {
          this.ctrlHoldTimer = null;
          this.setCheatSheetVisible(true);
        }, CHEAT_SHEET_HOLD_MS);
      }
      return;
    }

    this.clearCtrlHoldTimer();
    if (this.cheatSheetVisible) {
      this.setCheatSheetVisible(false);
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }

    const compiled = compileKeymap(
      this.callbacks.getKeymap?.() ?? DEFAULT_KEYMAP,
    );

    if (this.pendingChord !== null) {
      if (isModifierOnlyKey(event.key)) {
        return;
      }
      if (event.key === 'Escape') {
        this.clearPendingChord();
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const activePrefix = this.pendingChord;
      const lower = event.key.toLowerCase();
      const matchedSecond = compiled.twoStep.find(
        (item) => item.prefixRaw === activePrefix && item.secondKey === lower,
      );
      this.clearPendingChord();
      if (matchedSecond) {
        if (this.dispatchCommand(matchedSecond.commandId, event.repeat)) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
    }

    const matchedPrefix = compiled.twoStep.find((item) =>
      matchesChord(event, item.prefix),
    );
    if (matchedPrefix) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) {
        this.startPendingChord(matchedPrefix.prefixRaw);
      }
      return;
    }

    for (const binding of compiled.single) {
      if (!matchesChord(event, binding.chord)) {
        continue;
      }
      if (event.repeat) {
        event.preventDefault();
        return;
      }
      const handled = this.dispatchCommand(binding.commandId, false);
      if (handled) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }

    if (this.callbacks.onStripKeyDown?.(event)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  private readonly handleWheel = (event: WheelEvent): void => {
    if (!(event.ctrlKey || event.metaKey)) {
      return;
    }
    event.preventDefault();
    if (this.callbacks.onCommand) {
      if (event.deltaY < 0) {
        this.callbacks.onCommand('view.zoomIn');
      } else if (event.deltaY > 0) {
        this.callbacks.onCommand('view.zoomOut');
      }
      return;
    }
    if (event.deltaY < 0) {
      this.callbacks.onZoomIn?.();
    } else if (event.deltaY > 0) {
      this.callbacks.onZoomOut?.();
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    if (event.key === 'F13') {
      event.preventDefault();
      const wasHeld = this.isLassoHeld();
      this.f13Held = false;
      const nowHeld = this.isLassoHeld();
      if (wasHeld !== nowHeld) {
        this.callbacks.onLassoHoldChange?.(nowHeld);
      }
      return;
    }

    if (event.key === 'Alt') {
      this.altHeld = false;
      return;
    }

    if (event.key === 'Control') {
      this.clearCtrlHoldTimer();
      this.setCheatSheetVisible(false);
    }
  };

  private readonly handleBlur = (): void => {
    this.clearCtrlHoldTimer();
    this.clearPendingChord();
    this.setCheatSheetVisible(false);
    const wasHeld = this.isLassoHeld();
    this.f13Held = false;
    this.barrelLassoHeld = false;
    this.altHeld = false;
    this.panPointerId = null;
    if (wasHeld) {
      this.callbacks.onLassoHoldChange?.(false);
    }
    if (this.hoveringInside) {
      this.hoveringInside = false;
      this.callbacks.onHoverLeave?.();
    }
  };
}
