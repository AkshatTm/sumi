import {
  NodeViewContent,
  NodeViewWrapper,
  type ReactNodeViewProps,
} from '@tiptap/react';
import { useRef } from 'react';
import { CheckIcon } from '../../theme/icons';

const BOX_SIZE = 16;

export function TodoItemView({ node, updateAttributes }: ReactNodeViewProps) {
  const checked = node.attrs.checked === true;
  const penDownRef = useRef(false);

  return (
    <NodeViewWrapper
      data-testid="todo-item"
      data-checked={String(checked)}
      className="sumi-todo flex items-start gap-2"
    >
      <span
        contentEditable={false}
        style={{
          width: `${BOX_SIZE}px`,
          height: `${BOX_SIZE}px`,
          marginTop: '3px',
        }}
        className="relative shrink-0 inline-flex items-center justify-center"
      >
        <input
          type="checkbox"
          aria-label="Completed"
          data-testid="todo-checkbox"
          checked={checked}
          onPointerDown={(event) => {
            penDownRef.current = event.pointerType === 'pen';
          }}
          onKeyDown={() => {
            penDownRef.current = false;
          }}
          onClick={(event) => {
            if (penDownRef.current) {
              event.preventDefault();
            }
          }}
          onChange={(event) => {
            if (!penDownRef.current) {
              updateAttributes({ checked: event.target.checked });
            }
          }}
          style={{
            appearance: 'none',
            borderColor: checked ? 'var(--accent)' : 'var(--text-faint)',
            backgroundColor: checked ? 'var(--accent)' : 'transparent',
            transitionTimingFunction: 'var(--ease-atelier)',
          }}
          className="absolute inset-0 w-full h-full m-0 rounded-[4px] border cursor-pointer transition-[background-color,border-color,transform] duration-[160ms] active:scale-[0.95]"
        />
        <CheckIcon
          size={12}
          strokeWidth={2.1}
          style={{
            opacity: checked ? 1 : 0,
            transform: checked ? 'scale(1)' : 'scale(0.8)',
            transitionTimingFunction: 'var(--ease-atelier)',
          }}
          className="pointer-events-none relative text-[var(--bg-app)] transition-[opacity,transform] duration-[140ms]"
        />
      </span>
      <NodeViewContent
        className="min-w-0 flex-1"
        style={
          checked
            ? { color: 'var(--text-muted)', textDecoration: 'line-through' }
            : undefined
        }
      />
    </NodeViewWrapper>
  );
}
