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
  onTelemetry?: ((telemetry: PointerTelemetry) => void) | undefined;
}

let activeSurface: StripSurfaceHandler | null = null;

export function setActiveStripSurface(
  handler: StripSurfaceHandler | null,
): void {
  activeSurface = handler;
}

export function getActiveStripSurface(): StripSurfaceHandler | null {
  return activeSurface;
}
