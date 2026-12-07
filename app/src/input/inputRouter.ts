import type {
  EffectivePenMode,
  InputMode,
  PointerTelemetry,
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
  onTelemetry?: ((telemetry: PointerTelemetry) => void) | undefined;
  onPointerLift?: ((telemetry: PointerTelemetry) => void) | undefined;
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

export function classifyPointerEvent(
  event: ClassificationInput,
  state: ClassificationState,
  insideWritingStrip: boolean,
): PointerClassification {
  if (event.pointerType === 'pen') {
    const effectiveMode = resolveEffectivePenMode(event, state);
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
  private hoveringInside = false;
  private lastInputWasPen = false;
  private lastPenTimestamp = 0;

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
  } {
    return {
      f13Held: this.f13Held,
      altHeld: this.altHeld,
      activePointerId: this.activePointerId,
      activeStrokeMode: this.activeStrokeMode,
    };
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

    this.lastInputWasPen = true;
    this.lastPenTimestamp = now;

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
        for (let i = 0; i < coalesced.length; i++) {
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

  private readonly handleContextMenu = (event: MouseEvent): void => {
    const pointerType =
      'pointerType' in event
        ? String(
            (event as unknown as { pointerType?: unknown }).pointerType ?? '',
          )
        : '';
    const isPenContext =
      pointerType === 'pen' ||
      (pointerType === '' &&
        (this.activePointerId !== null ||
          (this.lastInputWasPen &&
            performance.now() - this.lastPenTimestamp < 1000)));

    if (isPenContext) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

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
      this.altHeld = true;
      return;
    }

    const mod = event.ctrlKey || event.metaKey;
    const lowerKey = event.key.toLowerCase();

    if (mod && !event.shiftKey && !event.altKey && lowerKey === 'q') {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) {
        this.callbacks.onQuickSwitcher?.();
      }
      return;
    }

    if (mod && !event.shiftKey && !event.altKey && lowerKey === 'n') {
      event.preventDefault();
      if (!event.repeat) {
        this.callbacks.onNewPage?.();
      }
      return;
    }

    if (mod && !event.altKey && event.key === 'Tab') {
      event.preventDefault();
      if (!event.repeat) {
        if (event.shiftKey) {
          this.callbacks.onPrevPage?.();
        } else {
          this.callbacks.onNextPage?.();
        }
      }
      return;
    }

    if (mod && event.shiftKey && !event.altKey && lowerKey === 's') {
      event.preventDefault();
      if (!event.repeat) {
        this.callbacks.onToggleSidebar?.();
      }
      return;
    }

    if (mod && !event.shiftKey && !event.altKey && lowerKey === 's') {
      event.preventDefault();
      if (!event.repeat) {
        this.callbacks.onCheckpoint?.();
      }
      return;
    }

    if (mod && !event.altKey && (event.key === '=' || event.key === '+')) {
      event.preventDefault();
      if (!event.repeat) {
        this.callbacks.onZoomIn?.();
      }
      return;
    }

    if (mod && !event.shiftKey && !event.altKey && event.key === '-') {
      event.preventDefault();
      if (!event.repeat) {
        this.callbacks.onZoomOut?.();
      }
      return;
    }

    if (mod && !event.shiftKey && !event.altKey && event.key === '0') {
      event.preventDefault();
      if (!event.repeat) {
        this.callbacks.onZoomReset?.();
      }
      return;
    }

    if (event.key === 'F11' && !event.altKey) {
      event.preventDefault();
      if (!event.repeat) {
        this.callbacks.onToggleFullPage?.();
      }
      return;
    }

    if (event.repeat) {
      return;
    }

    if (mod && event.shiftKey && event.key === 'F12') {
      event.preventDefault();
      this.callbacks.onTogglePerfOverlay?.();
      return;
    }

    if (mod && !event.shiftKey && !event.altKey && lowerKey === 't') {
      event.preventDefault();
      this.callbacks.onToggleDrawMode?.();
      return;
    }

    if (mod && !event.shiftKey && !event.altKey && lowerKey === 'e') {
      event.preventDefault();
      this.callbacks.onToggleEraseMode?.();
    }
  };

  private readonly handleWheel = (event: WheelEvent): void => {
    if (!(event.ctrlKey || event.metaKey)) {
      return;
    }
    event.preventDefault();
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
    }
  };

  private readonly handleBlur = (): void => {
    const wasHeld = this.isLassoHeld();
    this.f13Held = false;
    this.barrelLassoHeld = false;
    this.altHeld = false;
    if (wasHeld) {
      this.callbacks.onLassoHoldChange?.(false);
    }
    if (this.hoveringInside) {
      this.hoveringInside = false;
      this.callbacks.onHoverLeave?.();
    }
  };
}
