import type { EffectivePenMode, PointerTelemetry } from '../stores/modeStore';

export interface StripSurfaceHandler {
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
  onModifiers?: ((shiftKey: boolean, altKey: boolean) => void) | undefined;
  onTelemetry?: ((telemetry: PointerTelemetry) => void) | undefined;
}

export interface StripControlHandler {
  hasStrokes: () => boolean;
  commit: (mode: 'inline' | 'paragraph' | 'lineBreak') => Promise<boolean>;
  forceWordBreak: () => boolean;
  clear: () => boolean;
}

let activeSurface: StripSurfaceHandler | null = null;
let activePageSurface: StripSurfaceHandler | null = null;
let activeDrawSurface: StripSurfaceHandler | null = null;
let activeStripControl: StripControlHandler | null = null;
let activePagePanHandler: ((dx: number, dy: number) => void) | null = null;

export function setActiveStripSurface(
  handler: StripSurfaceHandler | null,
): void {
  activeSurface = handler;
}

export function getActiveStripSurface(): StripSurfaceHandler | null {
  return activeSurface;
}

export function setActivePageSurface(
  handler: StripSurfaceHandler | null,
): void {
  activePageSurface = handler;
}

export function getActivePageSurface(): StripSurfaceHandler | null {
  return activePageSurface;
}

export function setActiveDrawSurface(
  handler: StripSurfaceHandler | null,
): void {
  activeDrawSurface = handler;
}

export function getActiveDrawSurface(): StripSurfaceHandler | null {
  return activeDrawSurface;
}

export function setStripControl(handler: StripControlHandler | null): void {
  activeStripControl = handler;
}

export function getStripControl(): StripControlHandler | null {
  return activeStripControl;
}

export function setActivePagePanHandler(
  handler: ((dx: number, dy: number) => void) | null,
): void {
  activePagePanHandler = handler;
}

export function getActivePagePanHandler():
  | ((dx: number, dy: number) => void)
  | null {
  return activePagePanHandler;
}
