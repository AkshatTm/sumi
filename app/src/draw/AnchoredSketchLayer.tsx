import { useMemo } from 'react';
import {
  clampInkColor,
  EMPTY_SKETCH_STROKES,
  getAnchoredSketchId,
  useInkStore,
} from '../stores/inkStore';
import {
  computeStrokesBounds,
  type SketchStrokeData,
} from '../strip/inkEngine';
import {
  SKETCH_INK_COLOR_TOKENS,
  startLassoBoxMouseDrag,
} from './sketchActions';

const HIGHLIGHT_COLOR = 3;

export interface SketchPathsAndLassoProps {
  sketchId: string;
  strokes: readonly SketchStrokeData[];
}

export function SketchPathsAndLasso({
  sketchId,
  strokes,
}: SketchPathsAndLassoProps) {
  const lassoed = useInkStore((state) => state.lassoedSketchSelection);

  const lassoBounds = useMemo(() => {
    if (
      !lassoed ||
      lassoed.sketchId !== sketchId ||
      lassoed.strokeIds.length === 0
    ) {
      return null;
    }
    const idSet = new Set(lassoed.strokeIds);
    const selected = strokes.filter((s) => idSet.has(s.id));
    if (selected.length === 0) {
      return null;
    }
    const bounds = computeStrokesBounds(selected);
    if (!bounds.hasPoints) {
      return null;
    }
    return {
      x: bounds.minX - 4,
      y: bounds.minY - 4,
      width: Math.max(8, bounds.maxX - bounds.minX + 8),
      height: Math.max(8, bounds.maxY - bounds.minY + 8),
    };
  }, [lassoed, sketchId, strokes]);

  return (
    <>
      {[
        ...strokes.filter((stroke) => stroke.color === HIGHLIGHT_COLOR),
        ...strokes.filter((stroke) => stroke.color !== HIGHLIGHT_COLOR),
      ].map((stroke) => (
        <path
          key={stroke.id}
          data-sketch-stroke-id={stroke.id}
          d={stroke.svgPath}
          fill={SKETCH_INK_COLOR_TOKENS[clampInkColor(stroke.color)]}
        />
      ))}
      {lassoBounds !== null && (
        <rect
          data-testid="sketch-lasso-box"
          data-sketch-id={sketchId}
          x={lassoBounds.x}
          y={lassoBounds.y}
          width={lassoBounds.width}
          height={lassoBounds.height}
          fill="var(--selection)"
          stroke="var(--accent)"
          strokeWidth={1}
          strokeDasharray="4 3"
          style={{ pointerEvents: 'auto', cursor: 'move' }}
          onPointerDown={startLassoBoxMouseDrag}
        />
      )}
    </>
  );
}

export interface AnchoredSketchLayerProps {
  blockId: string;
  rev: number;
}

export function AnchoredSketchLayer({
  blockId,
  rev,
}: AnchoredSketchLayerProps) {
  const sketchId = useInkStore(
    (state) =>
      state.anchorBlockToSketchId.get(blockId) ?? getAnchoredSketchId(blockId),
  );
  const strokes = useInkStore((state) => {
    const revMap = state.sketchRevisions.get(sketchId);
    const exact = revMap?.get(rev);
    if (exact) {
      return exact;
    }
    if (rev <= 0) {
      return EMPTY_SKETCH_STROKES;
    }
    return state.sketchEntries.get(sketchId)?.strokes ?? EMPTY_SKETCH_STROKES;
  });
  const isLassoSelected = useInkStore(
    (state) => state.lassoedSketchSelection?.sketchId === sketchId,
  );

  if (blockId.length === 0 || (strokes.length === 0 && !isLassoSelected)) {
    return null;
  }

  return (
    <svg
      data-testid={`anchored-sketch-${blockId}`}
      data-anchored-block-id={blockId}
      data-sketch-id={sketchId}
      data-sketch-rev={String(rev)}
      aria-label="Anchored sketch annotations"
      className="pointer-events-none absolute inset-0 w-full h-full z-20 overflow-visible"
      style={{ overflow: 'visible' }}
    >
      <SketchPathsAndLasso sketchId={sketchId} strokes={strokes} />
    </svg>
  );
}
