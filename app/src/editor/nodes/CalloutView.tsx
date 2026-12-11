import {
  NodeViewContent,
  NodeViewWrapper,
  type ReactNodeViewProps,
} from '@tiptap/react';
import type { ComponentType } from 'react';
import { AnchoredSketchLayer } from '../../draw/AnchoredSketchLayer';
import {
  ChevronDownIcon,
  ComplexityIcon,
  EdgeCaseIcon,
  KeyIdeaIcon,
  MistakeIcon,
  NoteIcon,
  type SumiIconProps,
} from '../../theme/icons';

export type CalloutKind = 'key' | 'complexity' | 'edge' | 'mistake' | 'note';

export const CALLOUT_META: Record<
  CalloutKind,
  {
    label: string;
    color: string;
    tint: string;
    Icon: ComponentType<SumiIconProps>;
  }
> = {
  key: {
    label: 'Key idea',
    color: 'var(--callout-key)',
    tint: 'rgba(110, 168, 254, 0.08)',
    Icon: KeyIdeaIcon,
  },
  complexity: {
    label: 'Complexity',
    color: 'var(--callout-complexity)',
    tint: 'rgba(157, 134, 240, 0.08)',
    Icon: ComplexityIcon,
  },
  edge: {
    label: 'Edge case',
    color: 'var(--callout-edge)',
    tint: 'rgba(240, 179, 90, 0.08)',
    Icon: EdgeCaseIcon,
  },
  mistake: {
    label: 'Mistake',
    color: 'var(--callout-mistake)',
    tint: 'rgba(240, 118, 121, 0.08)',
    Icon: MistakeIcon,
  },
  note: {
    label: 'Note',
    color: 'var(--callout-note)',
    tint: 'rgba(164, 167, 178, 0.07)',
    Icon: NoteIcon,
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
  const { Icon } = meta;

  return (
    <NodeViewWrapper
      data-testid="callout-block"
      data-block-id={blockId}
      data-callout-kind={kind}
      style={{
        borderLeftColor: meta.color,
        backgroundColor: 'var(--bg-page)',
        backgroundImage: `linear-gradient(${meta.tint}, ${meta.tint})`,
      }}
      className="sumi-callout relative"
    >
      <div contentEditable={false} className="mb-1.5 flex items-center">
        <div
          style={{ color: meta.color }}
          className="relative inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[5px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] font-medium hover:border-[var(--line-strong)] transition-colors duration-[140ms]"
        >
          <Icon size={13} />
          <span data-testid="callout-kind-label">{meta.label}</span>
          <ChevronDownIcon size={12} className="text-[var(--text-muted)]" />
          <select
            data-testid="callout-kind-select"
            aria-label="Callout kind"
            value={kind}
            onChange={(event) => {
              updateAttributes({
                kind: normalizeCalloutKind(event.target.value),
              });
            }}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          >
            {(Object.keys(CALLOUT_META) as CalloutKind[]).map((key) => (
              <option
                key={key}
                value={key}
                style={{
                  backgroundColor: 'var(--bg-raised)',
                  color: 'var(--text)',
                }}
              >
                {CALLOUT_META[key].label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <NodeViewContent className="min-w-0" />
      <AnchoredSketchLayer blockId={blockId} rev={sketchRev} />
    </NodeViewWrapper>
  );
}
