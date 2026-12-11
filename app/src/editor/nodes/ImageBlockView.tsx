import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { useEffect, useRef, useState } from 'react';
import { usePageStore } from '../../stores/pageStore';
import { loadImageUrl } from './imageActions';

const MIN_WIDTH = 48;

function widthFromAttrs(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : null;
}

export function ImageBlockView({ node, updateAttributes }: ReactNodeViewProps) {
  const imageId =
    typeof node.attrs.imageId === 'string' ? node.attrs.imageId : '';
  const committedWidth = widthFromAttrs(node.attrs.width);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    let active = true;
    setFailed(false);
    loadImageUrl(imageId)
      .then((next) => {
        if (active) {
          setUrl(next);
        }
      })
      .catch(() => {
        if (active) {
          setFailed(true);
        }
      });
    return () => {
      active = false;
    };
  }, [imageId]);

  const startResize = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const frame = frameRef.current;
    const image = imageRef.current;
    if (!frame || !image) {
      return;
    }
    const startX = event.clientX;
    const zoom = usePageStore.getState().zoom;
    const startWidth = image.offsetWidth;
    const maxWidth = frame.parentElement?.offsetWidth ?? startWidth;
    let latest = startWidth;

    const handleMove = (moveEvent: PointerEvent) => {
      latest = Math.round(
        Math.min(
          maxWidth,
          Math.max(MIN_WIDTH, startWidth + (moveEvent.clientX - startX) / zoom),
        ),
      );
      setDragWidth(latest);
    };
    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      setDragWidth(null);
      if (latest !== startWidth) {
        updateAttributes({ width: latest });
      }
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const shownWidth = dragWidth ?? committedWidth;

  return (
    <NodeViewWrapper
      data-testid="image-block"
      data-image-id={imageId}
      data-width={committedWidth === null ? undefined : String(committedWidth)}
      className="sumi-image-block flex justify-center"
    >
      <div
        ref={frameRef}
        contentEditable={false}
        className="group relative max-w-full"
        style={{ width: shownWidth === null ? undefined : `${shownWidth}px` }}
      >
        {failed && (
          <div
            data-testid="image-block-error"
            className="px-3 py-2 text-[12px] text-[var(--text-muted)] border border-[var(--line-strong)] bg-[var(--bg-raised)] rounded-[6px]"
          >
            Image unavailable
          </div>
        )}
        {url !== null && !failed && (
          <img
            ref={imageRef}
            src={url}
            alt=""
            draggable={false}
            data-testid="image-block-img"
            style={{ width: shownWidth === null ? undefined : '100%' }}
            className="block max-w-full h-auto rounded-[6px] border border-transparent group-hover:border-[var(--line-strong)] transition-[border-color] duration-[140ms]"
          />
        )}
        <button
          type="button"
          aria-label="Resize image"
          data-testid="image-resize-handle"
          onPointerDown={startResize}
          style={{ cursor: 'nwse-resize' }}
          className="absolute right-1.5 bottom-1.5 w-4 h-4 p-0 flex items-center justify-center rounded-[4px] border border-[var(--line-strong)] bg-[var(--bg-raised)] opacity-0 group-hover:opacity-100 transition-[opacity,transform] duration-[140ms] active:scale-[0.95]"
        >
          <svg
            aria-hidden="true"
            width="8"
            height="8"
            viewBox="0 0 8 8"
            fill="none"
            stroke="var(--accent)"
            strokeWidth="1.4"
            strokeLinecap="round"
          >
            <path d="M2 7L7 2M5 7L7 5" />
          </svg>
        </button>
      </div>
    </NodeViewWrapper>
  );
}
