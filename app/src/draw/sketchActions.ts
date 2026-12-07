import { closeHistory } from '@tiptap/pm/history';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Editor } from '@tiptap/react';
import { ulid } from 'ulid';
import { clampInkColor, useInkStore } from '../stores/inkStore';
import { usePageStore } from '../stores/pageStore';
import type { InkColor } from '../stores/sizeStore';
import {
  computeStrokesBounds,
  hitTestStrokes,
  lassoSelectStrokes,
  outlineStrokes,
  type SketchStrokeData,
} from '../strip/inkEngine';

export const SKETCH_INK_COLOR_TOKENS: Record<InkColor, string> = {
  0: 'var(--ink-white)',
  1: 'var(--ink-blue)',
  2: 'var(--ink-red)',
  3: 'var(--ink-highlight)',
};

export type ResolvedDrawTarget =
  | {
      kind: 'sketch';
      sketchId: string;
      anchorBlock: 'self';
      element: Element;
      rect: DOMRect;
    }
  | {
      kind: 'block';
      sketchId: string;
      anchorBlock: string;
      element: Element;
      rect: DOMRect;
    }
  | {
      kind: 'new';
      insertPos: number;
      originLeft: number;
      originTop: number;
    };

export interface ExistingSketchTarget {
  sketchId: string;
  anchorBlock: 'self' | string;
  element: Element;
  rect: DOMRect;
}

function getRuledBodyElement(): Element | null {
  if (typeof document === 'undefined') {
    return null;
  }
  return document.querySelector('[data-testid="register-ruled-body"]');
}

function isRectNonEmpty(rect: DOMRect): boolean {
  return rect.width > 0 && rect.height > 0;
}

function pointInRect(x: number, y: number, rect: DOMRect): boolean {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

function isVisibleBlockElement(el: Element): boolean {
  const hiddenParent = el.closest('[hidden]');
  if (hiddenParent !== null) {
    return false;
  }
  const toggleContent = el.closest('[data-testid="toggle-content"]');
  if (toggleContent instanceof HTMLElement) {
    if (toggleContent.style.display === 'none' || toggleContent.hidden) {
      return false;
    }
  }
  return true;
}

function resolveBlockIdFromNode(el: Element): string {
  return el.getAttribute('data-block-id') ?? '';
}

function findTopLevelDocInsertion(
  editor: Editor,
  clientY: number,
): { insertPos: number; originLeft: number; originTop: number } {
  const ruledBody = getRuledBodyElement();
  const ruledRect = ruledBody?.getBoundingClientRect();
  const doc = editor.state.doc;

  const blocks: Array<{ start: number; end: number; rect: DOMRect }> = [];
  let offset = 0;
  for (let i = 0; i < doc.childCount; i += 1) {
    const child = doc.child(i);
    const start = offset;
    const end = start + child.nodeSize;
    offset = end;
    const id = typeof child.attrs.id === 'string' ? child.attrs.id : '';
    if (id.length === 0 || !ruledBody) {
      continue;
    }
    const el = ruledBody.querySelector(`[data-block-id="${id}"]`);
    if (!el || !isVisibleBlockElement(el)) {
      continue;
    }
    const rect = el.getBoundingClientRect();
    if (isRectNonEmpty(rect)) {
      blocks.push({ start, end, rect });
    }
  }

  for (let i = 0; i < blocks.length; i += 1) {
    const item = blocks[i];
    if (!item) {
      continue;
    }
    if (clientY < item.rect.top) {
      const prev = i > 0 ? blocks[i - 1] : undefined;
      return {
        insertPos: item.start,
        originLeft: ruledRect ? ruledRect.left : item.rect.left,
        originTop: prev ? prev.rect.bottom : (ruledRect?.top ?? item.rect.top),
      };
    }
  }

  const lastBlock = blocks[blocks.length - 1];
  return {
    insertPos: doc.content.size,
    originLeft: ruledRect?.left ?? lastBlock?.rect.left ?? 0,
    originTop: lastBlock?.rect.bottom ?? ruledRect?.top ?? 0,
  };
}

export function findExistingSketchTargetAtPoint(
  clientX: number,
  clientY: number,
): ExistingSketchTarget | null {
  const ruledBody = getRuledBodyElement();
  if (!ruledBody) {
    return null;
  }

  if (typeof document.elementsFromPoint === 'function') {
    const stack = document.elementsFromPoint(clientX, clientY);
    for (const item of stack) {
      if (!ruledBody.contains(item)) {
        continue;
      }
      const sketchEl = item.closest('[data-sketch-block="true"]');
      if (sketchEl && ruledBody.contains(sketchEl)) {
        const id = resolveBlockIdFromNode(sketchEl);
        if (id.length > 0) {
          return {
            sketchId: id,
            anchorBlock: 'self',
            element: sketchEl,
            rect: sketchEl.getBoundingClientRect(),
          };
        }
      }

      const containerEl = item.closest(
        '[data-testid="code-block-node"], [data-callout-kind], [data-toggle-block="true"]',
      );
      if (containerEl && ruledBody.contains(containerEl)) {
        const id = resolveBlockIdFromNode(containerEl);
        if (id.length > 0) {
          return {
            sketchId: useInkStore.getState().resolveSketchIdForBlock(id),
            anchorBlock: id,
            element: containerEl,
            rect: containerEl.getBoundingClientRect(),
          };
        }
      }

      const blockEl = item.closest('[data-block-id]');
      if (blockEl && ruledBody.contains(blockEl)) {
        const id = resolveBlockIdFromNode(blockEl);
        if (id.length > 0) {
          return {
            sketchId: useInkStore.getState().resolveSketchIdForBlock(id),
            anchorBlock: id,
            element: blockEl,
            rect: blockEl.getBoundingClientRect(),
          };
        }
      }
    }
  }

  const sketchNodes = ruledBody.querySelectorAll('[data-sketch-block="true"]');
  for (const el of sketchNodes) {
    if (!isVisibleBlockElement(el)) {
      continue;
    }
    const rect = el.getBoundingClientRect();
    if (isRectNonEmpty(rect) && pointInRect(clientX, clientY, rect)) {
      const id = resolveBlockIdFromNode(el);
      if (id.length > 0) {
        return {
          sketchId: id,
          anchorBlock: 'self',
          element: el,
          rect,
        };
      }
    }
  }

  const containerBlocks = ruledBody.querySelectorAll(
    '[data-testid="code-block-node"], [data-callout-kind], [data-toggle-block="true"]',
  );
  for (const el of containerBlocks) {
    if (!isVisibleBlockElement(el)) {
      continue;
    }
    const rect = el.getBoundingClientRect();
    if (isRectNonEmpty(rect) && pointInRect(clientX, clientY, rect)) {
      const id = resolveBlockIdFromNode(el);
      if (id.length > 0) {
        return {
          sketchId: useInkStore.getState().resolveSketchIdForBlock(id),
          anchorBlock: id,
          element: el,
          rect,
        };
      }
    }
  }

  const allBlocks = ruledBody.querySelectorAll('[data-block-id]');
  for (const el of allBlocks) {
    if (
      el.hasAttribute('data-sketch-block') ||
      !isVisibleBlockElement(el) ||
      el.closest(
        '[data-testid="code-block-node"], [data-callout-kind], [data-toggle-block="true"]',
      ) !== null
    ) {
      continue;
    }
    const rect = el.getBoundingClientRect();
    if (isRectNonEmpty(rect) && pointInRect(clientX, clientY, rect)) {
      const id = resolveBlockIdFromNode(el);
      if (id.length > 0) {
        return {
          sketchId: useInkStore.getState().resolveSketchIdForBlock(id),
          anchorBlock: id,
          element: el,
          rect,
        };
      }
    }
  }

  return null;
}

export function resolveDrawTargetAtPoint(
  editor: Editor,
  clientX: number,
  clientY: number,
): ResolvedDrawTarget {
  const existing = findExistingSketchTargetAtPoint(clientX, clientY);
  if (existing) {
    if (existing.anchorBlock === 'self') {
      return {
        kind: 'sketch',
        sketchId: existing.sketchId,
        anchorBlock: 'self',
        element: existing.element,
        rect: existing.rect,
      };
    }
    return {
      kind: 'block',
      sketchId: existing.sketchId,
      anchorBlock: existing.anchorBlock,
      element: existing.element,
      rect: existing.rect,
    };
  }
  const insertion = findTopLevelDocInsertion(editor, clientY);
  return {
    kind: 'new',
    insertPos: insertion.insertPos,
    originLeft: insertion.originLeft,
    originTop: insertion.originTop,
  };
}

function findNodeInDocBySketchTarget(
  doc: ProseMirrorNode,
  sketchId: string,
  anchorBlock: 'self' | string,
): { pos: number; node: ProseMirrorNode } | null {
  let match: { pos: number; node: ProseMirrorNode } | null = null;
  doc.descendants((node, pos) => {
    if (match !== null) {
      return false;
    }
    const id = typeof node.attrs.id === 'string' ? node.attrs.id : '';
    if (anchorBlock === 'self') {
      if (node.type.name === 'sketch' && id === sketchId) {
        match = { pos, node };
        return false;
      }
    } else if (node.type.name !== 'sketch' && id === anchorBlock) {
      match = { pos, node };
      return false;
    }
    return true;
  });
  return match;
}

export function getTargetElementById(
  sketchId: string,
  anchorBlock: 'self' | string,
): Element | null {
  const ruledBody = getRuledBodyElement();
  if (!ruledBody) {
    return null;
  }
  if (anchorBlock === 'self') {
    return ruledBody.querySelector(
      `[data-sketch-block="true"][data-block-id="${sketchId}"]`,
    );
  }
  return ruledBody.querySelector(
    `[data-block-id="${anchorBlock}"]:not([data-sketch-block="true"])`,
  );
}

function computeRequiredHeightLines(
  strokes: readonly SketchStrokeData[],
  currentHeightLines: number,
  ruleSpacing: number,
): number {
  const safeRule = ruleSpacing > 0 ? ruleSpacing : 28;
  const bounds = computeStrokesBounds(strokes);
  const needed = bounds.hasPoints
    ? Math.ceil((bounds.maxY + 12) / safeRule)
    : 4;
  return Math.max(4, currentHeightLines, needed);
}

function transformViewportPointsToLocal(
  screenPoints: Float32Array,
  originLeft: number,
  originTop: number,
  zoom: number,
  clampNonNegativeY: boolean,
): number[] {
  const safeZoom = zoom > 0 ? zoom : 1;
  const count = Math.floor(screenPoints.length / 3);
  const out: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const sx = screenPoints[i * 3] ?? 0;
    const sy = screenPoints[i * 3 + 1] ?? 0;
    const t = screenPoints[i * 3 + 2] ?? 0;
    const lx = (sx - originLeft) / safeZoom;
    const rawY = (sy - originTop) / safeZoom;
    const ly = clampNonNegativeY ? Math.max(0, rawY) : rawY;
    out.push(
      Math.round(lx * 100) / 100,
      Math.round(ly * 100) / 100,
      Math.round(t * 100) / 100,
    );
  }
  return out;
}

export async function commitFreeDrawStroke(
  editor: Editor,
  target: ResolvedDrawTarget,
  screenPoints: Float32Array,
  color: number,
  strokeWidth: number,
  ruleSpacing: number,
  zoom: number,
): Promise<boolean> {
  if (screenPoints.length < 3) {
    return false;
  }

  const originLeft =
    target.kind === 'new' ? target.originLeft : target.rect.left;
  const originTop = target.kind === 'new' ? target.originTop : target.rect.top;
  const localPoints = transformViewportPointsToLocal(
    screenPoints,
    originLeft,
    originTop,
    zoom,
    target.kind !== 'block',
  );
  if (localPoints.length < 3) {
    return false;
  }

  const safeWidth = strokeWidth > 0 ? strokeWidth : 2.2;
  const svgPath = await outlineStrokes(
    [new Float32Array(localPoints)],
    safeWidth,
  );
  const newStroke: SketchStrokeData = {
    id: ulid(),
    color: clampInkColor(color),
    width: safeWidth,
    points: localPoints,
    svgPath,
  };

  const inkStore = useInkStore.getState();

  if (target.kind === 'new') {
    const sketchType = editor.schema.nodes.sketch;
    if (!sketchType) {
      return false;
    }
    const sketchId = ulid();
    const nextStrokes = [newStroke];
    const heightLines = computeRequiredHeightLines(nextStrokes, 4, ruleSpacing);
    const nextRev = inkStore.commitSketchRevision(
      sketchId,
      'self',
      heightLines,
      nextStrokes,
    );
    const node = sketchType.create({
      id: sketchId,
      heightLines,
      rev: nextRev,
    });
    const safePos = Math.max(
      0,
      Math.min(target.insertPos, editor.state.doc.content.size),
    );
    const tr = editor.state.tr.insert(safePos, node);
    editor.view.dispatch(closeHistory(tr));
    return true;
  }

  const found = findNodeInDocBySketchTarget(
    editor.state.doc,
    target.sketchId,
    target.anchorBlock,
  );
  if (!found) {
    return false;
  }

  if (target.kind === 'sketch') {
    const currentRev = Number(found.node.attrs.rev ?? 0);
    const currentHeightLines = Number(found.node.attrs.heightLines ?? 4);
    const prevStrokes = inkStore.getSketchStrokesForRev(
      target.sketchId,
      currentRev,
    );
    const nextStrokes = [...prevStrokes, newStroke];
    const nextHeightLines = computeRequiredHeightLines(
      nextStrokes,
      currentHeightLines,
      ruleSpacing,
    );
    const nextRev = inkStore.commitSketchRevision(
      target.sketchId,
      'self',
      nextHeightLines,
      nextStrokes,
    );
    const tr = editor.state.tr.setNodeMarkup(found.pos, undefined, {
      ...found.node.attrs,
      heightLines: nextHeightLines,
      rev: nextRev,
    });
    editor.view.dispatch(closeHistory(tr));
    return true;
  }

  const currentRev = Number(found.node.attrs.sketchRev ?? 0);
  const prevStrokes = inkStore.getSketchStrokesForRev(
    target.sketchId,
    currentRev,
  );
  const nextStrokes = [...prevStrokes, newStroke];
  const nextRev = inkStore.commitSketchRevision(
    target.sketchId,
    target.anchorBlock,
    1,
    nextStrokes,
  );
  const tr = editor.state.tr.setNodeMarkup(found.pos, undefined, {
    ...found.node.attrs,
    sketchRev: nextRev,
  });
  editor.view.dispatch(closeHistory(tr));
  return true;
}

export async function eraseSketchAtPoint(
  editor: Editor,
  clientX: number,
  clientY: number,
  zoom: number,
): Promise<boolean> {
  const target = findExistingSketchTargetAtPoint(clientX, clientY);
  if (!target) {
    return false;
  }
  const found = findNodeInDocBySketchTarget(
    editor.state.doc,
    target.sketchId,
    target.anchorBlock,
  );
  if (!found) {
    return false;
  }
  const inkStore = useInkStore.getState();
  const currentRev =
    target.anchorBlock === 'self'
      ? Number(found.node.attrs.rev ?? 0)
      : Number(found.node.attrs.sketchRev ?? 0);
  const strokes = inkStore.getSketchStrokesForRev(target.sketchId, currentRev);
  if (strokes.length === 0) {
    return false;
  }

  const safeZoom = zoom > 0 ? zoom : 1;
  const localX = (clientX - target.rect.left) / safeZoom;
  const localY = (clientY - target.rect.top) / safeZoom;
  const hitIndices = await hitTestStrokes(
    strokes.map((s) => new Float32Array(s.points)),
    localX,
    localY,
    12 / safeZoom,
  );
  if (hitIndices.length === 0) {
    return false;
  }

  const latest = findNodeInDocBySketchTarget(
    editor.state.doc,
    target.sketchId,
    target.anchorBlock,
  );
  if (!latest) {
    return false;
  }
  const latestRev =
    target.anchorBlock === 'self'
      ? Number(latest.node.attrs.rev ?? 0)
      : Number(latest.node.attrs.sketchRev ?? 0);
  const latestStrokes = inkStore.getSketchStrokesForRev(
    target.sketchId,
    latestRev,
  );
  const erasedIds = new Set<string>();
  for (const idx of hitIndices) {
    const s = strokes[idx];
    if (s) {
      erasedIds.add(s.id);
    }
  }
  const remaining = latestStrokes.filter((s) => !erasedIds.has(s.id));
  if (remaining.length === latestStrokes.length) {
    return false;
  }

  const heightLines =
    target.anchorBlock === 'self'
      ? Number(latest.node.attrs.heightLines ?? 4)
      : 1;
  const nextRev = inkStore.commitSketchRevision(
    target.sketchId,
    target.anchorBlock,
    heightLines,
    remaining,
  );

  const tr = editor.state.tr.setNodeMarkup(latest.pos, undefined, {
    ...latest.node.attrs,
    ...(target.anchorBlock === 'self'
      ? { rev: nextRev }
      : { sketchRev: nextRev }),
  });
  editor.view.dispatch(closeHistory(tr));

  const lassoed = inkStore.lassoedSketchSelection;
  if (lassoed && lassoed.sketchId === target.sketchId) {
    const nextSelected = lassoed.strokeIds.filter((id) => !erasedIds.has(id));
    inkStore.setLassoedSketchSelection(
      nextSelected.length > 0 ? { ...lassoed, strokeIds: nextSelected } : null,
    );
  }
  return true;
}

export async function lassoSelectSketchInPolygon(
  editor: Editor,
  polygon: ReadonlyArray<{ x: number; y: number }>,
  zoom: number,
): Promise<boolean> {
  const inkStore = useInkStore.getState();
  if (polygon.length < 3 || inkStore.sketchEntries.size === 0) {
    inkStore.setLassoedSketchSelection(null);
    return false;
  }

  const safeZoom = zoom > 0 ? zoom : 1;
  const candidates: Array<{
    sketchId: string;
    anchorBlock: 'self' | string;
    element: Element;
    rect: DOMRect;
  }> = [];
  const seen = new Set<string>();

  const firstPt = polygon[0];
  if (firstPt) {
    const hit = findExistingSketchTargetAtPoint(firstPt.x, firstPt.y);
    if (hit) {
      seen.add(hit.sketchId);
      candidates.push(hit);
    }
  }

  for (const entry of inkStore.sketchEntries.values()) {
    if (seen.has(entry.id)) {
      continue;
    }
    const el = getTargetElementById(entry.id, entry.anchorBlock);
    if (!el || !isVisibleBlockElement(el)) {
      continue;
    }
    seen.add(entry.id);
    candidates.push({
      sketchId: entry.id,
      anchorBlock: entry.anchorBlock,
      element: el,
      rect: el.getBoundingClientRect(),
    });
  }

  for (const cand of candidates) {
    const found = findNodeInDocBySketchTarget(
      editor.state.doc,
      cand.sketchId,
      cand.anchorBlock,
    );
    if (!found) {
      continue;
    }
    const currentRev =
      cand.anchorBlock === 'self'
        ? Number(found.node.attrs.rev ?? 0)
        : Number(found.node.attrs.sketchRev ?? 0);
    const strokes = inkStore.getSketchStrokesForRev(cand.sketchId, currentRev);
    if (strokes.length === 0) {
      continue;
    }

    const localPoly = polygon.map((p) => ({
      x: (p.x - cand.rect.left) / safeZoom,
      y: (p.y - cand.rect.top) / safeZoom,
    }));
    const indices = await lassoSelectStrokes(
      strokes.map((s) => new Float32Array(s.points)),
      localPoly,
    );
    if (indices.length > 0) {
      const strokeIds = indices
        .map((idx) => strokes[idx]?.id ?? '')
        .filter((id) => id.length > 0);
      if (strokeIds.length > 0) {
        inkStore.setLassoedSketchSelection({
          sketchId: cand.sketchId,
          anchorBlock: cand.anchorBlock,
          strokeIds,
        });
        return true;
      }
    }
  }

  inkStore.setLassoedSketchSelection(null);
  return false;
}

async function translateStrokeData(
  stroke: SketchStrokeData,
  dx: number,
  dy: number,
): Promise<SketchStrokeData> {
  const count = Math.floor(stroke.points.length / 3);
  const nextPoints = new Array<number>(count * 3);
  for (let i = 0; i < count; i += 1) {
    nextPoints[i * 3] =
      Math.round(((stroke.points[i * 3] ?? 0) + dx) * 100) / 100;
    nextPoints[i * 3 + 1] =
      Math.round(((stroke.points[i * 3 + 1] ?? 0) + dy) * 100) / 100;
    nextPoints[i * 3 + 2] = stroke.points[i * 3 + 2] ?? 0;
  }
  const svgPath = await outlineStrokes(
    [new Float32Array(nextPoints)],
    stroke.width,
  );
  return {
    ...stroke,
    points: nextPoints,
    svgPath,
  };
}

export async function moveLassoedStrokes(
  editor: Editor,
  dx: number,
  dy: number,
  ruleSpacing = 28,
): Promise<boolean> {
  const inkStore = useInkStore.getState();
  const lassoed = inkStore.lassoedSketchSelection;
  if (!lassoed || lassoed.strokeIds.length === 0) {
    return false;
  }
  if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) {
    return false;
  }

  const found = findNodeInDocBySketchTarget(
    editor.state.doc,
    lassoed.sketchId,
    lassoed.anchorBlock,
  );
  if (!found) {
    return false;
  }

  const currentRev =
    lassoed.anchorBlock === 'self'
      ? Number(found.node.attrs.rev ?? 0)
      : Number(found.node.attrs.sketchRev ?? 0);
  const currentStrokes = inkStore.getSketchStrokesForRev(
    lassoed.sketchId,
    currentRev,
  );
  const selectedSet = new Set(lassoed.strokeIds);
  let movedAny = false;
  const nextStrokes = await Promise.all(
    currentStrokes.map(async (stroke) => {
      if (!selectedSet.has(stroke.id)) {
        return stroke;
      }
      movedAny = true;
      return translateStrokeData(stroke, dx, dy);
    }),
  );

  if (!movedAny) {
    return false;
  }

  const latest = findNodeInDocBySketchTarget(
    editor.state.doc,
    lassoed.sketchId,
    lassoed.anchorBlock,
  );
  if (!latest) {
    return false;
  }

  const nextHeightLines =
    lassoed.anchorBlock === 'self'
      ? computeRequiredHeightLines(
          nextStrokes,
          Number(latest.node.attrs.heightLines ?? 4),
          ruleSpacing,
        )
      : 1;

  const nextRev = inkStore.commitSketchRevision(
    lassoed.sketchId,
    lassoed.anchorBlock,
    nextHeightLines,
    nextStrokes,
  );

  const tr = editor.state.tr.setNodeMarkup(latest.pos, undefined, {
    ...latest.node.attrs,
    ...(lassoed.anchorBlock === 'self'
      ? { heightLines: nextHeightLines, rev: nextRev }
      : { sketchRev: nextRev }),
  });
  editor.view.dispatch(closeHistory(tr));
  return true;
}

export function deleteLassoedStrokes(editor: Editor): boolean {
  const inkStore = useInkStore.getState();
  const lassoed = inkStore.lassoedSketchSelection;
  if (!lassoed || lassoed.strokeIds.length === 0) {
    return false;
  }

  const found = findNodeInDocBySketchTarget(
    editor.state.doc,
    lassoed.sketchId,
    lassoed.anchorBlock,
  );
  if (!found) {
    return false;
  }

  const currentRev =
    lassoed.anchorBlock === 'self'
      ? Number(found.node.attrs.rev ?? 0)
      : Number(found.node.attrs.sketchRev ?? 0);
  const currentStrokes = inkStore.getSketchStrokesForRev(
    lassoed.sketchId,
    currentRev,
  );
  const selectedSet = new Set(lassoed.strokeIds);
  const remaining = currentStrokes.filter((s) => !selectedSet.has(s.id));
  if (remaining.length === currentStrokes.length) {
    return false;
  }

  const heightLines =
    lassoed.anchorBlock === 'self'
      ? Number(found.node.attrs.heightLines ?? 4)
      : 1;
  const nextRev = inkStore.commitSketchRevision(
    lassoed.sketchId,
    lassoed.anchorBlock,
    heightLines,
    remaining,
  );
  const tr = editor.state.tr.setNodeMarkup(found.pos, undefined, {
    ...found.node.attrs,
    ...(lassoed.anchorBlock === 'self'
      ? { rev: nextRev }
      : { sketchRev: nextRev }),
  });
  editor.view.dispatch(closeHistory(tr));
  inkStore.setLassoedSketchSelection(null);
  return true;
}

export function copyLassoedStrokes(editor: Editor): boolean {
  const inkStore = useInkStore.getState();
  const lassoed = inkStore.lassoedSketchSelection;
  if (!lassoed || lassoed.strokeIds.length === 0) {
    return false;
  }

  const found = findNodeInDocBySketchTarget(
    editor.state.doc,
    lassoed.sketchId,
    lassoed.anchorBlock,
  );
  if (!found) {
    return false;
  }

  const currentRev =
    lassoed.anchorBlock === 'self'
      ? Number(found.node.attrs.rev ?? 0)
      : Number(found.node.attrs.sketchRev ?? 0);
  const currentStrokes = inkStore.getSketchStrokesForRev(
    lassoed.sketchId,
    currentRev,
  );
  const selectedSet = new Set(lassoed.strokeIds);
  const selected = currentStrokes.filter((s) => selectedSet.has(s.id));
  if (selected.length === 0) {
    return false;
  }

  inkStore.setCopiedSketchStrokes(selected);
  return true;
}

export async function pasteCopiedSketchStrokes(
  editor: Editor,
  ruleSpacing = 28,
): Promise<boolean> {
  const inkStore = useInkStore.getState();
  const copied = inkStore.copiedSketchStrokes;
  if (copied.length === 0) {
    return false;
  }

  const pastedStrokes = await Promise.all(
    copied.map(async (stroke) => {
      const translated = await translateStrokeData(stroke, 16, 16);
      return {
        ...translated,
        id: ulid(),
      };
    }),
  );

  const lassoed = inkStore.lassoedSketchSelection;
  let targetSketchId = lassoed?.sketchId ?? '';
  let targetAnchorBlock: 'self' | string = lassoed?.anchorBlock ?? 'self';
  let found =
    targetSketchId.length > 0
      ? findNodeInDocBySketchTarget(
          editor.state.doc,
          targetSketchId,
          targetAnchorBlock,
        )
      : null;

  if (!found) {
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'sketch' && typeof node.attrs.id === 'string') {
        found = { pos, node };
        targetSketchId = node.attrs.id;
        targetAnchorBlock = 'self';
      }
      return true;
    });
  }

  if (!found) {
    const sketchType = editor.schema.nodes.sketch;
    if (!sketchType) {
      return false;
    }
    const newId = ulid();
    const heightLines = computeRequiredHeightLines(
      pastedStrokes,
      4,
      ruleSpacing,
    );
    const nextRev = inkStore.commitSketchRevision(
      newId,
      'self',
      heightLines,
      pastedStrokes,
    );
    const node = sketchType.create({ id: newId, heightLines, rev: nextRev });
    const tr = editor.state.tr.insert(editor.state.doc.content.size, node);
    editor.view.dispatch(closeHistory(tr));
    inkStore.setLassoedSketchSelection({
      sketchId: newId,
      anchorBlock: 'self',
      strokeIds: pastedStrokes.map((s) => s.id),
    });
    return true;
  }

  const currentRev =
    targetAnchorBlock === 'self'
      ? Number(found.node.attrs.rev ?? 0)
      : Number(found.node.attrs.sketchRev ?? 0);
  const currentStrokes = inkStore.getSketchStrokesForRev(
    targetSketchId,
    currentRev,
  );
  const nextStrokes = [...currentStrokes, ...pastedStrokes];
  const nextHeightLines =
    targetAnchorBlock === 'self'
      ? computeRequiredHeightLines(
          nextStrokes,
          Number(found.node.attrs.heightLines ?? 4),
          ruleSpacing,
        )
      : 1;
  const nextRev = inkStore.commitSketchRevision(
    targetSketchId,
    targetAnchorBlock,
    nextHeightLines,
    nextStrokes,
  );

  const tr = editor.state.tr.setNodeMarkup(found.pos, undefined, {
    ...found.node.attrs,
    ...(targetAnchorBlock === 'self'
      ? { heightLines: nextHeightLines, rev: nextRev }
      : { sketchRev: nextRev }),
  });
  editor.view.dispatch(closeHistory(tr));
  inkStore.setLassoedSketchSelection({
    sketchId: targetSketchId,
    anchorBlock: targetAnchorBlock,
    strokeIds: pastedStrokes.map((s) => s.id),
  });
  return true;
}

export function getActiveLassoViewportBounds(zoom: number): {
  sketchId: string;
  anchorBlock: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
} | null {
  const inkStore = useInkStore.getState();
  const lassoed = inkStore.lassoedSketchSelection;
  if (!lassoed || lassoed.strokeIds.length === 0) {
    return null;
  }
  const el = getTargetElementById(lassoed.sketchId, lassoed.anchorBlock);
  if (!el) {
    return null;
  }
  const entry = inkStore.sketchEntries.get(lassoed.sketchId);
  const strokes = entry?.strokes ?? [];
  const selectedSet = new Set(lassoed.strokeIds);
  const selected = strokes.filter((s) => selectedSet.has(s.id));
  const bounds = computeStrokesBounds(selected);
  if (!bounds.hasPoints) {
    return null;
  }
  const rect = el.getBoundingClientRect();
  const safeZoom = zoom > 0 ? zoom : 1;
  return {
    sketchId: lassoed.sketchId,
    anchorBlock: lassoed.anchorBlock,
    left: rect.left + (bounds.minX - 4) * safeZoom,
    top: rect.top + (bounds.minY - 4) * safeZoom,
    right: rect.left + (bounds.maxX + 4) * safeZoom,
    bottom: rect.top + (bounds.maxY + 4) * safeZoom,
  };
}

export function startLassoBoxMouseDrag(
  startEvent: React.PointerEvent<SVGRectElement>,
): void {
  if (startEvent.pointerType === 'pen') {
    return;
  }
  startEvent.preventDefault();
  startEvent.stopPropagation();

  const startX = startEvent.clientX;
  const startY = startEvent.clientY;
  const zoom = usePageStore.getState().zoom;
  const safeZoom = zoom > 0 ? zoom : 1;

  const handlePointerUp = (upEvent: PointerEvent) => {
    window.removeEventListener('pointerup', handlePointerUp, true);
    const dx = (upEvent.clientX - startX) / safeZoom;
    const dy = (upEvent.clientY - startY) / safeZoom;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
      return;
    }
    const activeEditor = getEditorFromGlobalStore();
    if (!activeEditor) {
      return;
    }
    void moveLassoedStrokes(activeEditor, dx, dy, getActiveRuleSpacing());
  };

  window.addEventListener('pointerup', handlePointerUp, true);
}

let activeRuleSpacingProvider: () => number = () => 28;
let activeEditorProvider: () => Editor | null = () => null;

export function registerSketchContextProviders(
  getEditor: () => Editor | null,
  getRuleSpacing: () => number,
): void {
  activeEditorProvider = getEditor;
  activeRuleSpacingProvider = getRuleSpacing;
}

function getEditorFromGlobalStore(): Editor | null {
  return activeEditorProvider();
}

function getActiveRuleSpacing(): number {
  return activeRuleSpacingProvider();
}
