import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';
import { useInkStore } from '../stores/inkStore';
import { AnchoredSketchLayer } from './AnchoredSketchLayer';

export interface ParagraphAnchoredOverlaysProps {
  docJson: string;
  zoom: number;
  bodyRef: React.RefObject<HTMLDivElement | null>;
}

interface AnchoredBlockSpec {
  blockId: string;
  sketchRev: number;
  blockIndex: number;
}

interface OverlayBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface RawDocNode {
  type?: string;
  attrs?: {
    id?: string;
    sketchRev?: number;
  };
  content?: RawDocNode[];
}

function collectNonViewAnchoredBlocks(docJson: string): AnchoredBlockSpec[] {
  const specs: AnchoredBlockSpec[] = [];
  let blockIndex = 0;

  const walk = (node: RawDocNode) => {
    const id = typeof node.attrs?.id === 'string' ? node.attrs.id : '';
    const isNativeNodeView =
      node.type === 'sketch' ||
      node.type === 'codeBlock' ||
      node.type === 'callout' ||
      node.type === 'toggle';
    if (id.length > 0 && !isNativeNodeView) {
      const sketchRev =
        typeof node.attrs?.sketchRev === 'number' &&
        Number.isFinite(node.attrs.sketchRev)
          ? node.attrs.sketchRev
          : 0;
      specs.push({ blockId: id, sketchRev, blockIndex });
      blockIndex += 1;
    } else if (id.length > 0) {
      blockIndex += 1;
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        walk(child);
      }
    }
  };

  try {
    const parsed = JSON.parse(docJson) as RawDocNode;
    walk(parsed);
  } catch {
    return [];
  }
  return specs;
}

export function ParagraphAnchoredOverlays({
  docJson,
  zoom,
  bodyRef,
}: ParagraphAnchoredOverlaysProps) {
  const sketchEntries = useInkStore((state) => state.sketchEntries);
  const anchorBlockToSketchId = useInkStore(
    (state) => state.anchorBlockToSketchId,
  );
  const lassoedSketchSelection = useInkStore(
    (state) => state.lassoedSketchSelection,
  );

  const [boxes, setBoxes] = useState<Map<string, OverlayBox>>(() => new Map());

  const activeSpecs = useMemo(() => {
    const docBlocks = collectNonViewAnchoredBlocks(docJson);
    return docBlocks.filter((spec) => {
      const sketchId =
        anchorBlockToSketchId.get(spec.blockId) ?? `anchor:${spec.blockId}`;
      const entry = sketchEntries.get(sketchId);
      const isSelected = lassoedSketchSelection?.sketchId === sketchId;
      return (
        isSelected ||
        (entry !== undefined &&
          (entry.strokes.length > 0 || spec.sketchRev > 0))
      );
    });
  }, [docJson, sketchEntries, anchorBlockToSketchId, lassoedSketchSelection]);

  const measurePositions = useCallback(() => {
    const bodyEl = bodyRef.current;
    if (!bodyEl || activeSpecs.length === 0) {
      setBoxes((prev) => (prev.size === 0 ? prev : new Map()));
      return;
    }
    const bodyRect = bodyEl.getBoundingClientRect();
    const safeZoom = zoom > 0 ? zoom : 1;
    const next = new Map<string, OverlayBox>();
    for (const spec of activeSpecs) {
      const el = bodyEl.querySelector(
        `[data-block-id="${spec.blockId}"]:not([data-sketch-block="true"])`,
      );
      if (!el) {
        continue;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 && rect.height <= 0) {
        continue;
      }
      next.set(spec.blockId, {
        left: (rect.left - bodyRect.left) / safeZoom,
        top: (rect.top - bodyRect.top) / safeZoom,
        width: rect.width / safeZoom,
        height: rect.height / safeZoom,
      });
    }
    setBoxes((prev) => {
      if (prev.size === next.size) {
        let same = true;
        for (const [key, val] of next) {
          const old = prev.get(key);
          if (
            !old ||
            Math.abs(old.left - val.left) > 0.25 ||
            Math.abs(old.top - val.top) > 0.25 ||
            Math.abs(old.width - val.width) > 0.25 ||
            Math.abs(old.height - val.height) > 0.25
          ) {
            same = false;
            break;
          }
        }
        if (same) {
          return prev;
        }
      }
      return next;
    });
  }, [activeSpecs, bodyRef, zoom]);

  useLayoutEffect(() => {
    measurePositions();
  }, [measurePositions]);

  useEffect(() => {
    const bodyEl = bodyRef.current;
    if (!bodyEl || activeSpecs.length === 0) {
      return;
    }
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => measurePositions())
        : null;
    resizeObserver?.observe(bodyEl);
    for (const spec of activeSpecs) {
      const el = bodyEl.querySelector(
        `[data-block-id="${spec.blockId}"]:not([data-sketch-block="true"])`,
      );
      if (el) {
        resizeObserver?.observe(el);
      }
    }

    const mutationObserver =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => measurePositions())
        : null;
    mutationObserver?.observe(bodyEl, {
      childList: true,
      subtree: true,
    });

    window.addEventListener('resize', measurePositions);
    return () => {
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      window.removeEventListener('resize', measurePositions);
    };
  }, [activeSpecs, bodyRef, measurePositions]);

  if (activeSpecs.length === 0) {
    return null;
  }

  return (
    <div
      data-testid="paragraph-anchored-overlays"
      className="pointer-events-none absolute inset-0 overflow-visible"
    >
      {activeSpecs.map((spec) => {
        const box = boxes.get(spec.blockId);
        return (
          <div
            key={spec.blockId}
            data-anchored-overlay-for={spec.blockId}
            data-block-index={String(spec.blockIndex)}
            style={{
              position: 'absolute',
              left: box ? `${box.left}px` : '0px',
              top: box ? `${box.top}px` : '0px',
              width: box && box.width > 0 ? `${box.width}px` : '100%',
              height: box && box.height > 0 ? `${box.height}px` : '100%',
              pointerEvents: 'none',
            }}
          >
            <AnchoredSketchLayer blockId={spec.blockId} rev={spec.sketchRev} />
          </div>
        );
      })}
    </div>
  );
}
