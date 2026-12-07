import {
  NodeViewContent,
  NodeViewWrapper,
  type ReactNodeViewProps,
} from '@tiptap/react';
import { AnchoredSketchLayer } from '../../draw/AnchoredSketchLayer';

export type CalloutKind = 'key' | 'complexity' | 'edge' | 'mistake' | 'note';

export const CALLOUT_META: Record<
  CalloutKind,
  { label: string; color: string; tint: string }
> = {
  key: {
    label: 'Key idea',
    color: '#6EA8FE',
    tint: 'rgba(110, 168, 254, 0.06)',
  },
  complexity: {
    label: 'Complexity',
    color: '#B48EF2',
    tint: 'rgba(180, 142, 242, 0.06)',
  },
  edge: {
    label: 'Edge case',
    color: '#F2B35B',
    tint: 'rgba(242, 179, 91, 0.06)',
  },
  mistake: {
    label: 'Mistake',
    color: '#F2777A',
    tint: 'rgba(242, 119, 122, 0.06)',
  },
  note: {
    label: 'Note',
    color: '#8B8F96',
    tint: 'rgba(139, 143, 150, 0.06)',
  },
};

export function normalizeCalloutKind(raw: unknown): CalloutKind {
  if (
    raw === 'key' ||
    raw === 'complexity' ||
    raw === 'edge' ||
    raw === 'mistake' ||
    raw === 'note'
  ) {
    return raw;
  }
  return 'key';
}

export function CalloutView({ node, updateAttributes }: ReactNodeViewProps) {
  const blockId = typeof node.attrs.id === 'string' ? node.attrs.id : '';
  const sketchRev = Number(node.attrs.sketchRev ?? 0);
  const kind = normalizeCalloutKind(node.attrs.kind);
  const meta = CALLOUT_META[kind];

  return (
    <NodeViewWrapper
      data-testid="callout-block"
      data-block-id={blockId}
      data-callout-kind={kind}
      style={{
        borderLeftColor: meta.color,
        backgroundColor: meta.tint,
      }}
      className="sumi-callout relative"
    >
      <div
        contentEditable={false}
        className="mb-1 flex items-center justify-between gap-2 text-[12px] text-[var(--text-muted)]"
      >
        <span data-testid="callout-kind-label" style={{ color: meta.color }}>
          {meta.label}
        </span>

        <select
          data-testid="callout-kind-select"
          aria-label="Callout kind"
          value={kind}
          onChange={(event) => {
            updateAttributes({
              kind: normalizeCalloutKind(event.target.value),
            });
          }}
          className="h-[22px] px-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-raised)] text-[11px] text-[var(--text-muted)]"
        >
          {(Object.keys(CALLOUT_META) as CalloutKind[]).map((key) => (
            <option key={key} value={key}>
              {CALLOUT_META[key].label}
            </option>
          ))}
        </select>
      </div>

      <NodeViewContent className="min-w-0" />
      <AnchoredSketchLayer blockId={blockId} rev={sketchRev} />
    </NodeViewWrapper>
  );
}
