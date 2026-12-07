import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { clampInkColor, useInkStore } from '../../stores/inkStore';
import { clampSizeLevel, type InkColor } from '../../stores/sizeStore';

const INK_COLOR_TOKENS: Record<InkColor, string> = {
  0: 'var(--ink-white)',
  1: 'var(--ink-blue)',
  2: 'var(--ink-red)',
  3: 'var(--ink-highlight)',
};

export function InkWordView({ node, selected }: ReactNodeViewProps) {
  const id = typeof node.attrs.id === 'string' ? node.attrs.id : '';
  const level = clampSizeLevel(Number(node.attrs.level ?? 1));
  const color = clampInkColor(Number(node.attrs.color ?? 0));
  const rawW = Number(node.attrs.w ?? 24);
  const rawH = Number(node.attrs.h ?? 20);
  const rawBaseline = Number(node.attrs.baseline ?? 16);
  const w = Number.isFinite(rawW) && rawW > 0 ? rawW : 24;
  const h = Number.isFinite(rawH) && rawH > 0 ? rawH : 20;
  const baseline = Number.isFinite(rawBaseline) ? rawBaseline : h;

  const entry = useInkStore((state) => state.words.get(id));
  const rangeSelected = useInkStore((state) => state.selectedWordIds.has(id));
  const isSelected = selected || rangeSelected;

  const variantPath =
    entry && entry.sizeLevel !== level
      ? entry.variants?.[level]?.svgPath
      : undefined;
  const svgPath = variantPath ?? entry?.svgPath ?? '';

  const colorToken = INK_COLOR_TOKENS[color];
  const marginBottomOffset = -(h - baseline);
  const marginBottomCss =
    Math.abs(marginBottomOffset) < 0.001
      ? '0px'
      : `${marginBottomOffset.toFixed(2)}px`;

  return (
    <NodeViewWrapper
      as="span"
      data-testid={`ink-word-${id}`}
      data-selected={isSelected ? 'true' : 'false'}
      style={{ display: 'inline' }}
      className="sumi-ink-word"
    >
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        data-ink-word-id={id}
        data-ink-level={level}
        data-ink-color={color}
        data-selected={isSelected ? 'true' : 'false'}
        aria-label={entry?.recognizedText ?? 'Handwritten word'}
        style={{
          display: 'inline-block',
          verticalAlign: 'baseline',
          marginBottom: marginBottomCss,
          backgroundColor: isSelected ? 'var(--selection)' : 'transparent',
          borderRadius: '3px',
          overflow: 'visible',
        }}
      >
        <path
          d={svgPath}
          fill={colorToken}
          transform={baseline !== 0 ? `translate(0, ${baseline})` : undefined}
        />
      </svg>
    </NodeViewWrapper>
  );
}
