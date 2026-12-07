import { closeHistory } from '@tiptap/pm/history';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/react';
import { ulid } from 'ulid';
import type { HeadingRecord, NormalizedWordPayload } from '../../ipc/types';
import {
  clampInkColor,
  type InkWordCacheEntry,
  useInkStore,
} from '../../stores/inkStore';
import { usePageStore } from '../../stores/pageStore';
import {
  SIZE_LEVEL_FACTORS,
  useSettingsStore,
} from '../../stores/settingsStore';
import {
  clampSizeLevel,
  type InkColor,
  type SizeLevel,
  useSizeStore,
} from '../../stores/sizeStore';
import {
  joinEncodedWords,
  rescaleEncodedWordSync,
  splitEncodedWord,
} from '../../strip/inkEngine';
import type { SupportedCodeLang } from '../languageDetect';
import type { CalloutKind } from '../nodes/CalloutView';

interface TopLevelBlockInfo {
  index: number;
  start: number;
  end: number;
  node: ProseMirrorNode;
}

interface SelectedInkWordInfo {
  pos: number;
  end: number;
  node: ProseMirrorNode;
}

function roundMetric(value: number): number {
  return Math.round(value * 100) / 100;
}

function findTopLevelBlock(
  doc: ProseMirrorNode,
  pos: number,
  isNodeSelection: boolean,
): TopLevelBlockInfo | null {
  if (doc.childCount === 0) {
    return null;
  }

  let offset = 0;
  for (let index = 0; index < doc.childCount; index += 1) {
    const child = doc.child(index);
    const start = offset;
    const end = start + child.nodeSize;
    const matches = isNodeSelection
      ? pos >= start && pos < end
      : pos >= start && pos <= end;
    if (matches) {
      return { index, start, end, node: child };
    }
    offset = end;
  }

  const lastIndex = doc.childCount - 1;
  const lastNode = doc.child(lastIndex);
  return {
    index: lastIndex,
    start: doc.content.size - lastNode.nodeSize,
    end: doc.content.size,
    node: lastNode,
  };
}

function collectSelectedParagraphs(
  editor: Editor,
): Array<{ pos: number; node: ProseMirrorNode }> {
  const { doc, selection } = editor.state;
  const result: Array<{ pos: number; node: ProseMirrorNode }> = [];
  const seen = new Set<number>();

  if (
    selection instanceof NodeSelection &&
    selection.node.type.name === 'paragraph'
  ) {
    result.push({ pos: selection.from, node: selection.node });
    return result;
  }

  doc.nodesBetween(selection.from, selection.to, (node, pos) => {
    if (node.type.name === 'paragraph' && !seen.has(pos)) {
      seen.add(pos);
      result.push({ pos, node });
      return false;
    }
    return true;
  });

  return result;
}

export function collectSelectedInkWords(editor: Editor): SelectedInkWordInfo[] {
  const { doc, selection } = editor.state;
  if (
    selection instanceof NodeSelection &&
    selection.node.type.name === 'inkWord'
  ) {
    return [
      {
        pos: selection.from,
        end: selection.to,
        node: selection.node,
      },
    ];
  }
  if (selection.empty) {
    return [];
  }
  const result: SelectedInkWordInfo[] = [];
  doc.nodesBetween(selection.from, selection.to, (node, pos) => {
    if (node.type.name === 'inkWord') {
      const end = pos + node.nodeSize;
      if (pos >= selection.from && end <= selection.to) {
        result.push({ pos, end, node });
      }
      return false;
    }
    return true;
  });
  return result;
}

function preserveInkWordSelection(
  tr: Editor['state']['tr'],
  wasNodeSelection: boolean,
  selFrom: number,
  selTo: number,
): void {
  if (wasNodeSelection) {
    if (selFrom < tr.doc.content.size) {
      tr.setSelection(NodeSelection.create(tr.doc, selFrom));
    }
    return;
  }
  const maxPos = tr.doc.content.size;
  const from = Math.max(0, Math.min(selFrom, maxPos));
  const to = Math.max(from, Math.min(selTo, maxPos));
  tr.setSelection(TextSelection.create(tr.doc, from, to));
}

function applyInkWordResize(
  editor: Editor,
  inkWords: SelectedInkWordInfo[],
  resolveTargetLevel: (current: SizeLevel) => SizeLevel,
): boolean {
  const { selection } = editor.state;
  const wasNodeSelection = selection instanceof NodeSelection;
  const selFrom = selection.from;
  const selTo = selection.to;
  const tr = editor.state.tr;
  const strokeWidths = useSettingsStore.getState().strokeWidths;
  const inkStore = useInkStore.getState();
  const updatedEntries: InkWordCacheEntry[] = [];
  let modified = false;

  for (const item of inkWords) {
    const currentLevel = clampSizeLevel(Number(item.node.attrs.level ?? 1));
    const targetLevel = resolveTargetLevel(currentLevel);
    if (targetLevel === currentLevel) {
      continue;
    }
    const oldFactor = SIZE_LEVEL_FACTORS[currentLevel] ?? 0.45;
    const newFactor = SIZE_LEVEL_FACTORS[targetLevel] ?? 0.45;
    const ratio = newFactor / oldFactor;
    const oldW = Number(item.node.attrs.w ?? 24);
    const oldH = Number(item.node.attrs.h ?? 20);
    const oldBaseline = Number(item.node.attrs.baseline ?? oldH);
    const newW = Math.max(1, roundMetric(oldW * ratio));
    const newH = Math.max(1, roundMetric(oldH * ratio));
    const newBaseline = roundMetric(oldBaseline * ratio);

    tr.setNodeMarkup(item.pos, undefined, {
      ...item.node.attrs,
      level: targetLevel,
      w: newW,
      h: newH,
      baseline: newBaseline,
    });
    modified = true;

    const id = typeof item.node.attrs.id === 'string' ? item.node.attrs.id : '';
    const existing = id.length > 0 ? inkStore.words.get(id) : undefined;
    if (existing) {
      const cachedVariant = existing.variants?.[targetLevel];
      const targetWidth = strokeWidths[targetLevel];
      const nextGeo = cachedVariant
        ? {
            strokesBytes: [...cachedVariant.strokesBytes],
            svgPath: cachedVariant.svgPath,
          }
        : rescaleEncodedWordSync(existing.strokesBytes, ratio, targetWidth);
      updatedEntries.push({
        ...existing,
        sizeLevel: targetLevel,
        width: newW,
        height: newH,
        baseline: newBaseline,
        strokesBytes: nextGeo.strokesBytes,
        svgPath: nextGeo.svgPath,
      });
    }
  }

  if (updatedEntries.length > 0) {
    inkStore.upsertWords(updatedEntries, true);
  }

  if (modified) {
    preserveInkWordSelection(tr, wasNodeSelection, selFrom, selTo);
    editor.view.dispatch(closeHistory(tr));
  }
  return true;
}

export function setSizeLevel(editor: Editor | null, level: SizeLevel): boolean {
  const clamped = clampSizeLevel(level);
  useSizeStore.getState().setLevel(clamped);

  if (!editor) {
    return true;
  }

  const inkWords = collectSelectedInkWords(editor);
  if (inkWords.length > 0) {
    return applyInkWordResize(editor, inkWords, () => clamped);
  }

  const paragraphs = collectSelectedParagraphs(editor);
  if (paragraphs.length === 0) {
    return true;
  }

  const tr = editor.state.tr;
  let modified = false;
  for (const item of paragraphs) {
    if (item.node.attrs.level !== clamped) {
      tr.setNodeMarkup(item.pos, undefined, {
        ...item.node.attrs,
        level: clamped,
      });
      modified = true;
    }
  }

  if (modified) {
    editor.view.dispatch(closeHistory(tr));
  }
  return true;
}

export function stepSizeLevel(editor: Editor | null, delta: -1 | 1): boolean {
  if (!editor) {
    if (delta > 0) {
      useSizeStore.getState().stepLevelUp();
    } else {
      useSizeStore.getState().stepLevelDown();
    }
    return true;
  }

  const inkWords = collectSelectedInkWords(editor);
  if (inkWords.length > 0) {
    const firstWord = inkWords[0];
    const firstCurrent = clampSizeLevel(
      Number(firstWord?.node.attrs.level ?? 1),
    );
    useSizeStore.getState().setLevel(clampSizeLevel(firstCurrent + delta));
    return applyInkWordResize(editor, inkWords, (current) =>
      clampSizeLevel(current + delta),
    );
  }

  const paragraphs = collectSelectedParagraphs(editor);
  if (paragraphs.length === 0) {
    if (delta > 0) {
      useSizeStore.getState().stepLevelUp();
    } else {
      useSizeStore.getState().stepLevelDown();
    }
    return true;
  }

  const first = paragraphs[0];
  const firstCurrent = clampSizeLevel(Number(first?.node.attrs.level ?? 1));
  useSizeStore.getState().setLevel(clampSizeLevel(firstCurrent + delta));

  const tr = editor.state.tr;
  let modified = false;
  for (const item of paragraphs) {
    const current = clampSizeLevel(Number(item.node.attrs.level ?? 1));
    const next = clampSizeLevel(current + delta);
    if (next !== current) {
      tr.setNodeMarkup(item.pos, undefined, {
        ...item.node.attrs,
        level: next,
      });
      modified = true;
    }
  }

  if (modified) {
    editor.view.dispatch(closeHistory(tr));
  }
  return true;
}

export function setInkColor(editor: Editor | null, color: InkColor): boolean {
  const clamped = clampInkColor(color);
  useSizeStore.getState().setColor(clamped);

  if (!editor) {
    return true;
  }

  const inkWords = collectSelectedInkWords(editor);
  if (inkWords.length === 0) {
    return true;
  }

  const { selection } = editor.state;
  const wasNodeSelection = selection instanceof NodeSelection;
  const selFrom = selection.from;
  const selTo = selection.to;
  const tr = editor.state.tr;
  const inkStore = useInkStore.getState();
  const updatedEntries: InkWordCacheEntry[] = [];
  let modified = false;

  for (const item of inkWords) {
    const currentColor = clampInkColor(Number(item.node.attrs.color ?? 0));
    if (currentColor !== clamped) {
      tr.setNodeMarkup(item.pos, undefined, {
        ...item.node.attrs,
        color: clamped,
      });
      modified = true;
      const id =
        typeof item.node.attrs.id === 'string' ? item.node.attrs.id : '';
      const existing = id.length > 0 ? inkStore.words.get(id) : undefined;
      if (existing) {
        updatedEntries.push({
          ...existing,
          color: clamped,
        });
      }
    }
  }

  if (updatedEntries.length > 0) {
    inkStore.upsertWords(updatedEntries, true);
  }
  if (modified) {
    preserveInkWordSelection(tr, wasNodeSelection, selFrom, selTo);
    editor.view.dispatch(closeHistory(tr));
  }
  return true;
}

export function insertInkWordsAtCaret(
  editor: Editor,
  words: ReadonlyArray<NormalizedWordPayload & { id?: string | undefined }>,
  level: SizeLevel,
  color: InkColor,
  mode: 'inline' | 'paragraph' | 'lineBreak',
): string[] {
  if (words.length === 0) {
    return [];
  }
  const { state, view } = editor;
  const { schema, selection } = state;
  const inkWordType = schema.nodes.inkWord;
  const paragraphType = schema.nodes.paragraph;
  if (!inkWordType) {
    return [];
  }

  const clampedLevel = clampSizeLevel(level);
  const clampedColor = clampInkColor(color);
  const inkStore = useInkStore.getState();
  const pageId =
    inkStore.pageId ?? usePageStore.getState().activePage?.id ?? '';

  const entries: InkWordCacheEntry[] = [];
  const insertedIds: string[] = [];
  const wordNodes: ProseMirrorNode[] = [];

  for (let i = 0; i < words.length; i += 1) {
    const payload = words[i];
    if (!payload) {
      continue;
    }
    const id = payload.id && payload.id.length > 0 ? payload.id : ulid();
    insertedIds.push(id);
    entries.push({
      id,
      pageId,
      sizeLevel: clampedLevel,
      color: clampedColor,
      width: payload.width,
      height: payload.height,
      baseline: payload.baseline,
      strokesBytes: [...payload.strokesBytes],
      rawStrokesBytes: [...payload.rawStrokesBytes],
      svgPath: payload.svgPath,
      recognizedText: null,
    });
    if (i > 0) {
      wordNodes.push(schema.text(' '));
    }
    wordNodes.push(
      inkWordType.create({
        id,
        level: clampedLevel,
        color: clampedColor,
        w: payload.width,
        h: payload.height,
        baseline: payload.baseline,
      }),
    );
  }

  if (wordNodes.length === 0) {
    return [];
  }

  inkStore.upsertWords(entries, true);

  const tr = state.tr;
  const { $from } = selection;

  if ($from.parent.type.name === 'codeBlock' && paragraphType) {
    const insertAt = $from.depth >= 1 ? $from.after(1) : tr.doc.content.size;
    const paraChildren = [...wordNodes];
    if (mode === 'lineBreak' && schema.nodes.hardBreak) {
      paraChildren.push(schema.nodes.hardBreak.create());
    }
    const newPara = paragraphType.create(
      { id: ulid(), level: clampedLevel },
      paraChildren,
    );
    if (mode === 'paragraph') {
      const trailingPara = paragraphType.create({
        id: ulid(),
        level: clampedLevel,
      });
      tr.insert(insertAt, [newPara, trailingPara]);
      const targetPos = Math.min(
        insertAt + newPara.nodeSize + 1,
        tr.doc.content.size,
      );
      tr.setSelection(TextSelection.near(tr.doc.resolve(targetPos)));
    } else {
      tr.insert(insertAt, newPara);
      const targetPos = Math.min(
        insertAt + newPara.nodeSize - 1,
        tr.doc.content.size,
      );
      tr.setSelection(TextSelection.near(tr.doc.resolve(targetPos)));
    }
    view.dispatch(closeHistory(tr));
    return insertedIds;
  }

  if (
    $from.parent.type.name === 'paragraph' &&
    $from.parent.content.size === 0 &&
    $from.parent.attrs.level !== clampedLevel
  ) {
    const paraPos = $from.before();
    tr.setNodeMarkup(paraPos, undefined, {
      ...$from.parent.attrs,
      level: clampedLevel,
    });
  }

  const inlineNodes = [...wordNodes];
  if (selection.empty && $from.nodeBefore) {
    const before = $from.nodeBefore;
    if (
      before.type.name === 'inkWord' ||
      (before.isText && !(before.text ?? '').endsWith(' '))
    ) {
      inlineNodes.unshift(schema.text(' '));
    }
  }

  let hasTrailingSpace = false;
  if (mode === 'inline' && selection.empty && $from.nodeAfter) {
    const after = $from.nodeAfter;
    if (
      after.type.name === 'inkWord' ||
      (after.isText && !(after.text ?? '').startsWith(' '))
    ) {
      inlineNodes.push(schema.text(' '));
      hasTrailingSpace = true;
    }
  }

  if (mode === 'lineBreak' && schema.nodes.hardBreak) {
    inlineNodes.push(schema.nodes.hardBreak.create());
  }

  const replaceFrom = selection.from;
  const replaceTo = selection.to;
  tr.replaceWith(replaceFrom, replaceTo, inlineNodes);

  let inlineSize = 0;
  for (const n of inlineNodes) {
    inlineSize += n.nodeSize;
  }
  const endPos = replaceFrom + inlineSize - (hasTrailingSpace ? 1 : 0);

  if (mode === 'paragraph' && paragraphType) {
    tr.split(endPos, 1, [
      { type: paragraphType, attrs: { id: ulid(), level: clampedLevel } },
    ]);
    const nextParaCaret = Math.min(endPos + 2, tr.doc.content.size);
    tr.setSelection(TextSelection.near(tr.doc.resolve(nextParaCaret)));
  } else {
    const clampedPos = Math.min(endPos, tr.doc.content.size);
    tr.setSelection(TextSelection.near(tr.doc.resolve(clampedPos)));
  }

  view.dispatch(closeHistory(tr));
  return insertedIds;
}

export function deleteLastWord(editor: Editor): boolean {
  const { state, view } = editor;
  const { selection, doc } = state;

  if (!selection.empty) {
    const tr = state.tr.delete(selection.from, selection.to);
    view.dispatch(closeHistory(tr));
    return true;
  }

  const { $from } = selection;
  const before = $from.nodeBefore;
  if (!before) {
    if ($from.pos > 1) {
      return editor.commands.joinBackward();
    }
    return false;
  }

  if (before.type.name === 'inkWord') {
    const from = $from.pos - before.nodeSize;
    const tr = state.tr.delete(from, $from.pos);
    view.dispatch(closeHistory(tr));
    return true;
  }

  if (before.isText) {
    const text = before.text ?? '';
    if (/^[ \t]+$/.test(text)) {
      const beforeTextPos = $from.pos - before.nodeSize;
      const $beforeText = doc.resolve(beforeTextPos);
      const prevNode = $beforeText.nodeBefore;
      if (prevNode && prevNode.type.name === 'inkWord') {
        const from = beforeTextPos - prevNode.nodeSize;
        const tr = state.tr.delete(from, $from.pos);
        view.dispatch(closeHistory(tr));
        return true;
      }
      const tr = state.tr.delete(beforeTextPos, $from.pos);
      view.dispatch(closeHistory(tr));
      return true;
    }

    const match = /\S+\s*$/.exec(text);
    if (match) {
      const from = $from.pos - match[0].length;
      const tr = state.tr.delete(from, $from.pos);
      view.dispatch(closeHistory(tr));
      return true;
    }
  }

  const from = $from.pos - before.nodeSize;
  const tr = state.tr.delete(from, $from.pos);
  view.dispatch(closeHistory(tr));
  return true;
}

export async function joinSelectedInkWords(editor: Editor): Promise<boolean> {
  const inkWords = collectSelectedInkWords(editor);
  if (inkWords.length < 2) {
    return false;
  }

  const { doc, schema } = editor.state;
  const inkWordType = schema.nodes.inkWord;
  if (!inkWordType) {
    return false;
  }

  for (let i = 1; i < inkWords.length; i += 1) {
    const prev = inkWords[i - 1];
    const curr = inkWords[i];
    if (!prev || !curr) {
      return false;
    }
    const betweenText = doc.textBetween(prev.end, curr.pos, '\n', '\n');
    if (betweenText.trim().length > 0) {
      return false;
    }
    const $prev = doc.resolve(prev.pos);
    const $curr = doc.resolve(curr.pos);
    if ($prev.parent !== $curr.parent) {
      return false;
    }
  }

  const inkStore = useInkStore.getState();
  const encodedList: number[][] = [];
  for (const item of inkWords) {
    const id = typeof item.node.attrs.id === 'string' ? item.node.attrs.id : '';
    const entry = id.length > 0 ? inkStore.words.get(id) : undefined;
    if (!entry) {
      return false;
    }
    encodedList.push(entry.strokesBytes);
  }

  const firstItem = inkWords[0];
  const lastItem = inkWords[inkWords.length - 1];
  if (!firstItem || !lastItem) {
    return false;
  }

  const level = clampSizeLevel(Number(firstItem.node.attrs.level ?? 1));
  const color = clampInkColor(Number(firstItem.node.attrs.color ?? 0));
  const strokeWidth = useSettingsStore.getState().strokeWidths[level];
  const gap = Math.max(
    4,
    Math.round(Number(firstItem.node.attrs.h ?? 20) * 0.25),
  );

  const joined = await joinEncodedWords(encodedList, gap, strokeWidth);
  if (!joined) {
    return false;
  }

  const newId = ulid();
  const pageId =
    inkStore.pageId ?? usePageStore.getState().activePage?.id ?? '';

  inkStore.upsertWord(
    {
      id: newId,
      pageId,
      sizeLevel: level,
      color,
      width: joined.width,
      height: joined.height,
      baseline: joined.baseline,
      strokesBytes: [...joined.strokesBytes],
      rawStrokesBytes: [...joined.rawStrokesBytes],
      svgPath: joined.svgPath,
      recognizedText: null,
    },
    true,
  );

  const joinedNode = inkWordType.create({
    id: newId,
    level,
    color,
    w: joined.width,
    h: joined.height,
    baseline: joined.baseline,
  });

  const tr = editor.state.tr.replaceWith(
    firstItem.pos,
    lastItem.end,
    joinedNode,
  );
  tr.setSelection(NodeSelection.create(tr.doc, firstItem.pos));
  editor.view.dispatch(closeHistory(tr));
  return true;
}

function findTargetInkWordForSplit(editor: Editor): SelectedInkWordInfo | null {
  const { selection } = editor.state;
  if (
    selection instanceof NodeSelection &&
    selection.node.type.name === 'inkWord'
  ) {
    return {
      pos: selection.from,
      end: selection.to,
      node: selection.node,
    };
  }
  if (!selection.empty) {
    const selected = collectSelectedInkWords(editor);
    if (selected.length === 1 && selected[0]) {
      return selected[0];
    }
    return null;
  }
  const before = selection.$from.nodeBefore;
  if (before && before.type.name === 'inkWord') {
    return {
      pos: selection.$from.pos - before.nodeSize,
      end: selection.$from.pos,
      node: before,
    };
  }
  return null;
}

export function canSplitInkWordAtSelection(editor: Editor): boolean {
  return findTargetInkWordForSplit(editor) !== null;
}

export async function splitInkWordAtSelection(
  editor: Editor,
): Promise<boolean> {
  const target = findTargetInkWordForSplit(editor);
  if (!target) {
    return false;
  }

  const id =
    typeof target.node.attrs.id === 'string' ? target.node.attrs.id : '';
  const inkStore = useInkStore.getState();
  const entry = id.length > 0 ? inkStore.words.get(id) : undefined;
  if (!entry) {
    return false;
  }

  const level = clampSizeLevel(Number(target.node.attrs.level ?? 1));
  const color = clampInkColor(Number(target.node.attrs.color ?? 0));
  const strokeWidth = useSettingsStore.getState().strokeWidths[level];
  const parts = await splitEncodedWord(entry.strokesBytes, strokeWidth);
  if (parts.length < 2) {
    return false;
  }

  const { schema } = editor.state;
  const inkWordType = schema.nodes.inkWord;
  if (!inkWordType) {
    return false;
  }

  const pageId =
    inkStore.pageId ?? usePageStore.getState().activePage?.id ?? '';
  const newEntries: InkWordCacheEntry[] = [];
  const nodes: ProseMirrorNode[] = [];

  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!part) {
      continue;
    }
    const partId = ulid();
    newEntries.push({
      id: partId,
      pageId,
      sizeLevel: level,
      color,
      width: part.width,
      height: part.height,
      baseline: part.baseline,
      strokesBytes: [...part.strokesBytes],
      rawStrokesBytes: [...part.rawStrokesBytes],
      svgPath: part.svgPath,
      recognizedText: null,
    });
    if (i > 0) {
      nodes.push(schema.text(' '));
    }
    nodes.push(
      inkWordType.create({
        id: partId,
        level,
        color,
        w: part.width,
        h: part.height,
        baseline: part.baseline,
      }),
    );
  }

  if (nodes.length < 3) {
    return false;
  }

  inkStore.upsertWords(newEntries, true);

  const tr = editor.state.tr.replaceWith(target.pos, target.end, nodes);
  const firstNodeSize = nodes[0]?.nodeSize ?? 1;
  const caretPos = Math.min(
    target.pos + firstNodeSize + 1,
    tr.doc.content.size,
  );
  tr.setSelection(TextSelection.near(tr.doc.resolve(caretPos)));
  editor.view.dispatch(closeHistory(tr));
  return true;
}

export function deleteInkWordsByIds(
  editor: Editor,
  ids: readonly string[],
): boolean {
  if (ids.length === 0) {
    return false;
  }
  const idSet = new Set(ids);
  const targets: Array<{ pos: number; end: number }> = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'inkWord') {
      const id = typeof node.attrs.id === 'string' ? node.attrs.id : '';
      if (idSet.has(id)) {
        targets.push({ pos, end: pos + node.nodeSize });
      }
      return false;
    }
    return true;
  });

  if (targets.length === 0) {
    return false;
  }

  const tr = editor.state.tr;
  for (let i = targets.length - 1; i >= 0; i -= 1) {
    const target = targets[i];
    if (!target) {
      continue;
    }
    tr.delete(target.pos, target.end);
  }
  editor.view.dispatch(closeHistory(tr));
  return true;
}

export function selectInkWordsByIds(
  editor: Editor,
  ids: readonly string[],
): boolean {
  if (ids.length === 0) {
    return false;
  }
  const idSet = new Set(ids);
  const matched: Array<{ pos: number; end: number }> = [];

  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'inkWord') {
      const id = typeof node.attrs.id === 'string' ? node.attrs.id : '';
      if (idSet.has(id)) {
        matched.push({ pos, end: pos + node.nodeSize });
      }
      return false;
    }
    return true;
  });

  if (matched.length === 0) {
    return false;
  }

  const { doc } = editor.state;
  const tr = editor.state.tr;
  if (matched.length === 1 && matched[0]) {
    tr.setSelection(NodeSelection.create(doc, matched[0].pos));
  } else {
    const first = matched[0];
    const last = matched[matched.length - 1];
    if (!first || !last) {
      return false;
    }
    tr.setSelection(TextSelection.create(doc, first.pos, last.end));
  }
  editor.view.dispatch(tr.setMeta('addToHistory', false));
  return true;
}

function insertBlockNode(
  editor: Editor,
  node: ProseMirrorNode,
  focusMode: 'inside' | 'after',
): boolean {
  const { state, view } = editor;
  const { selection, schema } = state;
  const paragraphType = schema.nodes.paragraph;
  const tr = state.tr;

  let insertedPos = 0;
  let needsTrailingParagraph = false;

  if (selection instanceof NodeSelection) {
    const insertAt = selection.to;
    insertedPos = insertAt;
    needsTrailingParagraph =
      focusMode === 'after' && insertAt >= state.doc.content.size;
    if (needsTrailingParagraph && paragraphType) {
      const trailing = paragraphType.create({ id: ulid(), level: 1 });
      tr.insert(insertAt, [node, trailing]);
    } else {
      tr.insert(insertAt, node);
    }
  } else {
    const $from = selection.$from;
    const isTopLevelEmptyParagraph =
      $from.depth === 1 &&
      $from.parent.type.name === 'paragraph' &&
      $from.parent.content.size === 0;

    if (isTopLevelEmptyParagraph) {
      const replaceFrom = $from.before(1);
      const replaceTo = $from.after(1);
      const indexInDoc = $from.index(0);
      const isLastInDoc = indexInDoc === state.doc.childCount - 1;
      insertedPos = replaceFrom;
      needsTrailingParagraph = focusMode === 'after' && isLastInDoc;
      if (needsTrailingParagraph && paragraphType) {
        const trailing = paragraphType.create({ id: ulid(), level: 1 });
        tr.replaceWith(replaceFrom, replaceTo, [node, trailing]);
      } else {
        tr.replaceWith(replaceFrom, replaceTo, node);
      }
    } else {
      const insertAt = $from.depth >= 1 ? $from.after(1) : selection.to;
      const isLastInDoc = insertAt >= state.doc.content.size;
      insertedPos = insertAt;
      needsTrailingParagraph = focusMode === 'after' && isLastInDoc;
      if (needsTrailingParagraph && paragraphType) {
        const trailing = paragraphType.create({ id: ulid(), level: 1 });
        tr.insert(insertAt, [node, trailing]);
      } else {
        tr.insert(insertAt, node);
      }
    }
  }

  if (focusMode === 'inside') {
    const insideTarget = Math.min(insertedPos + 1, tr.doc.content.size);
    tr.setSelection(TextSelection.near(tr.doc.resolve(insideTarget)));
  } else {
    const afterPos = Math.min(
      insertedPos + node.nodeSize + (needsTrailingParagraph ? 1 : 0),
      tr.doc.content.size,
    );
    tr.setSelection(TextSelection.near(tr.doc.resolve(afterPos)));
  }

  view.dispatch(closeHistory(tr));
  return true;
}

export function insertCodeBlockWithText(
  editor: Editor,
  text: string,
  language: SupportedCodeLang,
): boolean {
  const codeBlockType = editor.schema.nodes.codeBlock;
  if (!codeBlockType) {
    return false;
  }
  const lineCount = text.split('\n').length;
  const collapsed = lineCount > 25;
  const content = text.length > 0 ? editor.schema.text(text) : undefined;
  const node = codeBlockType.create(
    {
      id: ulid(),
      language,
      collapsed,
    },
    content,
  );
  return insertBlockNode(editor, node, 'inside');
}

export function insertCallout(editor: Editor, kind: CalloutKind): boolean {
  const calloutType = editor.schema.nodes.callout;
  const paragraphType = editor.schema.nodes.paragraph;
  if (!calloutType || !paragraphType) {
    return false;
  }
  const inner = paragraphType.create({ id: ulid(), level: 1 });
  const node = calloutType.create({ id: ulid(), kind }, inner);
  return insertBlockNode(editor, node, 'inside');
}

export function insertToggle(editor: Editor, summary = 'Toggle'): boolean {
  const toggleType = editor.schema.nodes.toggle;
  const paragraphType = editor.schema.nodes.paragraph;
  if (!toggleType || !paragraphType) {
    return false;
  }
  const inner = paragraphType.create({ id: ulid(), level: 1 });
  const node = toggleType.create({ id: ulid(), open: true, summary }, inner);
  return insertBlockNode(editor, node, 'inside');
}

export function insertDivider(editor: Editor): boolean {
  const dividerType = editor.schema.nodes.divider;
  if (!dividerType) {
    return false;
  }
  const node = dividerType.create({ id: ulid() });
  return insertBlockNode(editor, node, 'after');
}

export function moveCurrentBlock(
  editor: Editor,
  direction: 'up' | 'down',
): boolean {
  const { state, view } = editor;
  const { doc, selection } = state;
  const isNodeSel = selection instanceof NodeSelection;
  const current = findTopLevelBlock(doc, selection.from, isNodeSel);
  if (!current) {
    return false;
  }

  const offsetInBlock = Math.max(0, selection.from - current.start);

  if (direction === 'up') {
    if (current.index <= 0) {
      return false;
    }
    const prevNode = doc.child(current.index - 1);
    const prevStart = current.start - prevNode.nodeSize;
    const tr = state.tr.replaceWith(prevStart, current.end, [
      current.node,
      prevNode,
    ]);
    if (isNodeSel && prevStart < tr.doc.content.size) {
      tr.setSelection(NodeSelection.create(tr.doc, prevStart));
    } else {
      const targetPos = Math.min(
        prevStart +
          Math.min(offsetInBlock, Math.max(1, current.node.nodeSize - 1)),
        tr.doc.content.size,
      );
      tr.setSelection(TextSelection.near(tr.doc.resolve(targetPos)));
    }
    view.dispatch(closeHistory(tr));
    return true;
  }

  if (current.index >= doc.childCount - 1) {
    return false;
  }
  const nextNode = doc.child(current.index + 1);
  const nextEnd = current.end + nextNode.nodeSize;
  const tr = state.tr.replaceWith(current.start, nextEnd, [
    nextNode,
    current.node,
  ]);
  const newStart = current.start + nextNode.nodeSize;
  if (isNodeSel && newStart < tr.doc.content.size) {
    tr.setSelection(NodeSelection.create(tr.doc, newStart));
  } else {
    const targetPos = Math.min(
      newStart +
        Math.min(offsetInBlock, Math.max(1, current.node.nodeSize - 1)),
      tr.doc.content.size,
    );
    tr.setSelection(TextSelection.near(tr.doc.resolve(targetPos)));
  }
  view.dispatch(closeHistory(tr));
  return true;
}

export function deleteCurrentBlock(editor: Editor): boolean {
  const { state, view } = editor;
  const { doc, selection, schema } = state;
  const isNodeSel = selection instanceof NodeSelection;
  const current = findTopLevelBlock(doc, selection.from, isNodeSel);
  if (!current) {
    return false;
  }

  if (doc.childCount <= 1) {
    const paragraphType = schema.nodes.paragraph;
    if (!paragraphType) {
      return false;
    }
    const replacement = paragraphType.create({ id: ulid(), level: 1 });
    const tr = state.tr.replaceWith(0, doc.content.size, replacement);
    tr.setSelection(TextSelection.near(tr.doc.resolve(1)));
    view.dispatch(closeHistory(tr));
    return true;
  }

  const tr = state.tr.delete(current.start, current.end);
  const nextPos = Math.min(current.start, tr.doc.content.size);
  tr.setSelection(TextSelection.near(tr.doc.resolve(nextPos)));
  view.dispatch(closeHistory(tr));
  return true;
}

export function extractHeadings(doc: ProseMirrorNode): HeadingRecord[] {
  const headings: HeadingRecord[] = [];
  doc.descendants((node) => {
    if (node.type.name !== 'paragraph') {
      return true;
    }
    const rawLevel = Number(node.attrs.level ?? 1);
    const tocLevel = rawLevel === 3 ? 1 : rawLevel === 2 ? 2 : null;
    if (tocLevel === null) {
      return false;
    }
    const blockId =
      typeof node.attrs.id === 'string' && node.attrs.id.length > 0
        ? node.attrs.id
        : `block-${headings.length}`;
    const text = node.textContent;
    headings.push({
      blockId,
      level: tocLevel,
      text: text.length > 0 ? text : null,
      position: headings.length,
    });
    return false;
  });
  return headings;
}
