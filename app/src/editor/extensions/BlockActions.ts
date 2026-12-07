import { closeHistory } from '@tiptap/pm/history';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/react';
import { ulid } from 'ulid';
import type { HeadingRecord } from '../../ipc/types';
import {
  clampSizeLevel,
  type SizeLevel,
  useSizeStore,
} from '../../stores/sizeStore';
import type { SupportedCodeLang } from '../languageDetect';
import type { CalloutKind } from '../nodes/CalloutView';

interface TopLevelBlockInfo {
  index: number;
  start: number;
  end: number;
  node: ProseMirrorNode;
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

export function setSizeLevel(editor: Editor | null, level: SizeLevel): boolean {
  const clamped = clampSizeLevel(level);
  useSizeStore.getState().setLevel(clamped);

  if (!editor) {
    return true;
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
