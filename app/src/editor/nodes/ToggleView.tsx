import {
  NodeViewContent,
  NodeViewWrapper,
  type ReactNodeViewProps,
} from '@tiptap/react';
import { AnchoredSketchLayer } from '../../draw/AnchoredSketchLayer';
import { ChevronRightIcon } from '../../theme/icons';

export function ToggleView({ node, updateAttributes }: ReactNodeViewProps) {
  const blockId = typeof node.attrs.id === 'string' ? node.attrs.id : '';
  const sketchRev = Number(node.attrs.sketchRev ?? 0);
  const open = Boolean(node.attrs.open);
  const summary =
    typeof node.attrs.summary === 'string' ? node.attrs.summary : 'Toggle';

  return (
    <NodeViewWrapper
      data-testid="toggle-block"
      data-block-id={blockId}
      data-open={String(open)}
      className="sumi-toggle relative"
    >
      <div
        contentEditable={false}
        style={{ minHeight: 'var(--rule-spacing)' }}
        className="flex items-center gap-2"
      >
        <button
          type="button"
          data-testid="toggle-chevron-btn"
          aria-expanded={open}
          aria-label={open ? 'Collapse toggle' : 'Expand toggle'}
          onClick={() => updateAttributes({ open: !open })}
          className="w-5 h-5 shrink-0 flex items-center justify-center rounded-[5px] border border-transparent bg-transparent text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--bg-raised)] transition-[color,background-color,transform] duration-[140ms] active:scale-[0.95] cursor-pointer"
        >
          <ChevronRightIcon
            size={14}
            style={{
              transform: open ? 'rotate(90deg)' : 'rotate(0deg)',
              transitionTimingFunction: 'var(--ease-atelier)',
            }}
            className="transition-transform duration-[140ms]"
          />
        </button>

        <input
          type="text"
          data-testid="toggle-summary-input"
          data-sumi-toggle-summary="true"
          aria-label="Toggle summary"
          value={summary}
          onChange={(event) =>
            updateAttributes({ summary: event.target.value })
          }
          placeholder="Toggle summary"
          style={{
            fontSize: '16px',
            lineHeight: 'var(--rule-spacing)',
            fontFamily: 'var(--font-ui)',
          }}
          className="flex-1 min-w-0 bg-transparent border-0 p-0 text-[var(--text)] placeholder:text-[var(--text-faint)] focus:outline-none"
        />
      </div>

      <div
        data-testid="toggle-content"
        hidden={!open}
        style={{ display: open ? 'block' : 'none' }}
        className="pl-7"
      >
        <NodeViewContent />
      </div>
      <AnchoredSketchLayer blockId={blockId} rev={sketchRev} />
    </NodeViewWrapper>
  );
}
