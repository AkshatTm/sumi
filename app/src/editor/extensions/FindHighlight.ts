import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Extension } from '@tiptap/react';
import { type InkWordCacheEntry, useInkStore } from '../../stores/inkStore';

export type PageFindMatchKind = 'text' | 'code' | 'toggleSummary' | 'ink';

export interface PageFindMatch {
  kind: PageFindMatchKind;
  from: number;
  to: number;
  blockId: string;
  inkWordId?: string | undefined;
}

export interface FindHighlightMeta {
  query: string;
  activeIndex: number;
}

interface FindPluginState {
  query: string;
  activeIndex: number;
  decorations: DecorationSet;
}

export const FIND_HIGHLIGHT_PLUGIN_KEY = new PluginKey<FindPluginState>(
  'sumiFindHighlight',
);

export function collectPageFindMatches(
  doc: ProseMirrorNode,
  query: string,
  words: ReadonlyMap<string, InkWordCacheEntry>,
): PageFindMatch[] {
  const normalized = query.trim().toLowerCase();
  if (normalized.length === 0) {
    return [];
  }

  const matches: PageFindMatch[] = [];

  const scanNode = (
    node: ProseMirrorNode,
    nodePos: number,
    currentBlockId: string,
    isRoot: boolean,
  ): void => {
    const rawId =
      typeof node.attrs.id === 'string' && node.attrs.id.length > 0
        ? node.attrs.id
        : currentBlockId;

    if (node.type.name === 'toggle') {
      const summary =
        typeof node.attrs.summary === 'string'
          ? node.attrs.summary.toLowerCase()
          : '';
      if (summary.length > 0) {
        let idx = summary.indexOf(normalized);
        while (idx !== -1) {
          matches.push({
            kind: 'toggleSummary',
            from: nodePos,
            to: nodePos + node.nodeSize,
            blockId: rawId,
          });
          idx = summary.indexOf(
            normalized,
            idx + Math.max(1, normalized.length),
          );
        }
      }
    }

    if (node.type.name === 'codeBlock') {
      const codeLower = node.textContent.toLowerCase();
      let idx = codeLower.indexOf(normalized);
      while (idx !== -1) {
        matches.push({
          kind: 'code',
          from: nodePos,
          to: nodePos + node.nodeSize,
          blockId: rawId,
        });
        idx = codeLower.indexOf(
          normalized,
          idx + Math.max(1, normalized.length),
        );
      }
      return;
    }

    if (node.type.name === 'inkWord') {
      const wordId = typeof node.attrs.id === 'string' ? node.attrs.id : '';
      const recognized =
        wordId.length > 0 ? (words.get(wordId)?.recognizedText ?? null) : null;
      if (recognized?.toLowerCase().includes(normalized)) {
        matches.push({
          kind: 'ink',
          from: nodePos,
          to: nodePos + node.nodeSize,
          blockId: rawId,
          inkWordId: wordId,
        });
      }
      return;
    }

    if (node.isText) {
      const lower = (node.text ?? '').toLowerCase();
      let idx = lower.indexOf(normalized);
      while (idx !== -1) {
        matches.push({
          kind: 'text',
          from: nodePos + idx,
          to: nodePos + idx + normalized.length,
          blockId: currentBlockId,
        });
        idx = lower.indexOf(normalized, idx + Math.max(1, normalized.length));
      }
      return;
    }

    const contentBase = isRoot ? nodePos : nodePos + 1;
    node.forEach((child, offset) => {
      scanNode(child, contentBase + offset, rawId, false);
    });
  };

  scanNode(doc, 0, '', true);
  return matches;
}

function buildDecorations(
  doc: ProseMirrorNode,
  query: string,
  activeIndex: number,
): DecorationSet {
  const matches = collectPageFindMatches(
    doc,
    query,
    useInkStore.getState().words,
  );
  if (matches.length === 0) {
    return DecorationSet.empty;
  }

  const decorations: Decoration[] = [];
  const blockDecorations = new Map<
    string,
    { from: number; to: number; active: boolean }
  >();

  for (let i = 0; i < matches.length; i += 1) {
    const match = matches[i];
    if (!match) {
      continue;
    }
    const isActive = i === activeIndex;
    if (match.kind === 'text') {
      decorations.push(
        Decoration.inline(match.from, match.to, {
          class: isActive
            ? 'sumi-find-match sumi-find-match-active'
            : 'sumi-find-match',
          'data-find-match': isActive ? 'active' : 'true',
        }),
      );
    } else if (match.kind === 'ink') {
      decorations.push(
        Decoration.node(match.from, match.to, {
          class: isActive
            ? 'sumi-find-match sumi-find-match-active'
            : 'sumi-find-match',
          'data-find-match': isActive ? 'active' : 'true',
        }),
      );
    } else {
      const key = `${match.from}:${match.to}`;
      const prev = blockDecorations.get(key);
      blockDecorations.set(key, {
        from: match.from,
        to: match.to,
        active: Boolean(prev?.active) || isActive,
      });
    }
  }

  for (const item of blockDecorations.values()) {
    decorations.push(
      Decoration.node(item.from, item.to, {
        class: item.active ? 'sumi-find-block-active' : 'sumi-find-block-match',
        'data-find-block-match': item.active ? 'active' : 'true',
      }),
    );
  }

  return DecorationSet.create(doc, decorations);
}

export const FindHighlight = Extension.create({
  name: 'findHighlight',

  addProseMirrorPlugins() {
    return [
      new Plugin<FindPluginState>({
        key: FIND_HIGHLIGHT_PLUGIN_KEY,
        state: {
          init: () => ({
            query: '',
            activeIndex: 0,
            decorations: DecorationSet.empty,
          }),
          apply: (tr, prev) => {
            const meta = tr.getMeta(FIND_HIGHLIGHT_PLUGIN_KEY) as
              | FindHighlightMeta
              | undefined;
            const query = meta ? meta.query : prev.query;
            const activeIndex = meta ? meta.activeIndex : prev.activeIndex;
            if (!meta && !tr.docChanged) {
              return prev;
            }
            return {
              query,
              activeIndex,
              decorations: buildDecorations(tr.doc, query, activeIndex),
            };
          },
        },
        props: {
          decorations(state) {
            return FIND_HIGHLIGHT_PLUGIN_KEY.getState(state)?.decorations;
          },
        },
      }),
    ];
  },
});
