import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { Extension } from '@tiptap/react';
import { ulid } from 'ulid';

const BLOCK_TYPES_WITH_ID = new Set([
  'paragraph',
  'codeBlock',
  'callout',
  'toggle',
  'divider',
  'sketch',
]);

const UNIQUE_BLOCK_ID_KEY = new PluginKey('sumiUniqueBlockId');

function repairBlockIdsTransaction(
  doc: ProseMirrorNode,
  tr: Transaction,
): boolean {
  const seenIds = new Set<string>();
  let modified = false;

  doc.descendants((node, pos) => {
    if (!BLOCK_TYPES_WITH_ID.has(node.type.name)) {
      return;
    }
    const rawId = typeof node.attrs.id === 'string' ? node.attrs.id.trim() : '';
    if (rawId.length === 0 || seenIds.has(rawId)) {
      const nextId = ulid();
      const isDuplicate = rawId.length > 0 && seenIds.has(rawId);
      seenIds.add(nextId);
      tr.setNodeMarkup(pos, undefined, {
        ...node.attrs,
        id: nextId,
        ...(isDuplicate && 'sketchRev' in node.attrs ? { sketchRev: 0 } : {}),
      });
      modified = true;
    } else {
      seenIds.add(rawId);
    }
  });

  return modified;
}

export const UniqueBlockId = Extension.create({
  name: 'uniqueBlockId',

  onCreate() {
    const tr = this.editor.state.tr;
    if (repairBlockIdsTransaction(this.editor.state.doc, tr)) {
      tr.setMeta('addToHistory', false);
      this.editor.view.dispatch(tr);
    }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: UNIQUE_BLOCK_ID_KEY,
        appendTransaction(transactions, _oldState, newState) {
          if (!transactions.some((tr) => tr.docChanged)) {
            return null;
          }
          const tr = newState.tr;
          if (!repairBlockIdsTransaction(newState.doc, tr)) {
            return null;
          }
          tr.setMeta('addToHistory', false);
          return tr;
        },
      }),
    ];
  },
});
