import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { SketchPathsAndLasso } from '../../draw/AnchoredSketchLayer';
import { EMPTY_SKETCH_STROKES, useInkStore } from '../../stores/inkStore';
import { useModeStore } from '../../stores/modeStore';

export function SketchView({ node }: ReactNodeViewProps) {
  const id = typeof node.attrs.id === 'string' ? node.attrs.id : '';
  const rawLines = Number(node.attrs.heightLines ?? 4);
  const heightLines =
    Number.isFinite(rawLines) && rawLines > 0 ? Math.round(rawLines) : 4;
  const rev = Number(node.attrs.rev ?? 0);

  const mode = useModeStore((state) => state.mode);
  const strokes = useInkStore((state) => {
    const revMap = state.sketchRevisions.get(id);
    const exact = revMap?.get(rev);
    if (exact) {
      return exact;
    }
    if (rev <= 0) {
      return EMPTY_SKETCH_STROKES;
    }
    return state.sketchEntries.get(id)?.strokes ?? EMPTY_SKETCH_STROKES;
  });

  return (
    <NodeViewWrapper
      data-sketch-block="true"
      data-testid="sketch-block"
      data-block-id={id}
      data-height-lines={String(heightLines)}
      data-rev={String(rev)}
      style={{
        height: `calc(var(--rule-spacing) * ${heightLines})`,
        border: mode === 'draw' ? '1px dashed var(--line)' : 'none',
        boxSizing: 'border-box',
      }}
      className="sumi-sketch-placeholder relative w-full"
    >
      <svg
        data-testid={`sketch-svg-${id}`}
        data-sketch-id={id}
        data-sketch-rev={String(rev)}
        aria-label="Free-draw sketch region"
        className="w-full h-full block overflow-visible"
        style={{ overflow: 'visible' }}
      >
        <SketchPathsAndLasso sketchId={id} strokes={strokes} />
      </svg>
    </NodeViewWrapper>
  );
}
