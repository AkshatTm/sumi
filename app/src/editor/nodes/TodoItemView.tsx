import {
  NodeViewContent,
  NodeViewWrapper,
  type ReactNodeViewProps,
} from '@tiptap/react';
import { useRef } from 'react';

const BOX_SIZE = 16;
const CHECK_MARK =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 10' fill='none' stroke='%23212121' stroke-width='1.8'%3E%3Cpath d='M1.5 5.2l2.3 2.3 4.7-5'/%3E%3C/svg%3E\")";

export function TodoItemView({ node, updateAttributes }: ReactNodeViewProps) {
  const checked = node.attrs.checked === true;
  const penDownRef = useRef(false);

  return (
    <NodeViewWrapper
      data-testid="todo-item"
      data-checked={String(checked)}
      className="sumi-todo flex items-start gap-2"
    >
      <input
        type="checkbox"
        aria-label="Completed"
        data-testid="todo-checkbox"
        contentEditable={false}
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
          width: `${BOX_SIZE}px`,
          height: `${BOX_SIZE}px`,
          marginTop: '3px',
          borderRadius: '4px',
          border: `1px solid ${checked ? 'var(--accent)' : 'var(--text-faint)'}`,
          backgroundColor: checked ? 'var(--accent)' : 'transparent',
          backgroundImage: checked ? CHECK_MARK : 'none',
          backgroundPosition: 'center',
          backgroundRepeat: 'no-repeat',
          backgroundSize: '10px 10px',
        }}
        className="shrink-0 m-0 cursor-pointer"
      />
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
