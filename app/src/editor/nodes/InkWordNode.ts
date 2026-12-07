import { Plugin, PluginKey } from '@tiptap/pm/state';
import { mergeAttributes, Node, ReactNodeViewRenderer } from '@tiptap/react';
import { clampInkColor, useInkStore } from '../../stores/inkStore';
import { clampSizeLevel } from '../../stores/sizeStore';
import {
  canSplitInkWordAtSelection,
  splitInkWordAtSelection,
} from '../extensions/BlockActions';
import { InkWordView } from './InkWordView';

const INK_WORD_SELECTION_KEY = new PluginKey('sumiInkWordSelection');

function parsePositiveNumber(raw: string | null, fallback: number): number {
  if (raw === null) {
    return fallback;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const InkWordNode = Node.create({
  name: 'inkWord',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      id: {
        default: '',
        parseHTML: (element: HTMLElement) =>
          element.getAttribute('data-ink-word-id') ?? '',
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-ink-word-id':
            typeof attributes.id === 'string' ? attributes.id : '',
        }),
      },
      level: {
        default: 1,
        parseHTML: (element: HTMLElement) =>
          clampSizeLevel(Number(element.getAttribute('data-ink-level') ?? '1')),
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-ink-level': String(
            clampSizeLevel(Number(attributes.level ?? 1)),
          ),
        }),
      },
      color: {
        default: 0,
        parseHTML: (element: HTMLElement) =>
          clampInkColor(Number(element.getAttribute('data-ink-color') ?? '0')),
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-ink-color': String(
            clampInkColor(Number(attributes.color ?? 0)),
          ),
        }),
      },
      w: {
        default: 24,
        parseHTML: (element: HTMLElement) =>
          parsePositiveNumber(element.getAttribute('data-ink-w'), 24),
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-ink-w': String(Number(attributes.w ?? 24)),
        }),
      },
      h: {
        default: 20,
        parseHTML: (element: HTMLElement) =>
          parsePositiveNumber(element.getAttribute('data-ink-h'), 20),
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-ink-h': String(Number(attributes.h ?? 20)),
        }),
      },
      baseline: {
        default: 16,
        parseHTML: (element: HTMLElement) => {
          const raw = element.getAttribute('data-ink-baseline');
          const parsed = raw !== null ? Number(raw) : 16;
          return Number.isFinite(parsed) ? parsed : 16;
        },
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-ink-baseline': String(Number(attributes.baseline ?? 16)),
        }),
      },
    };
  },

  parseHTML() {
    return [
      { tag: 'span[data-ink-word-id]' },
      { tag: 'svg[data-ink-word-id]' },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        class: 'sumi-ink-word',
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(InkWordView, { as: 'span' });
  },

  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        key: INK_WORD_SELECTION_KEY,
        props: {
          handleKeyDown(_view, event) {
            if (
              (event.key === ' ' || event.code === 'Space') &&
              !event.ctrlKey &&
              !event.altKey &&
              !event.metaKey &&
              !event.shiftKey
            ) {
              if (!canSplitInkWordAtSelection(editor)) {
                return false;
              }
              const wasEmptySelection = editor.state.selection.empty;
              event.preventDefault();
              void splitInkWordAtSelection(editor).then((didSplit) => {
                if (!didSplit && wasEmptySelection) {
                  editor.commands.insertContent(' ');
                }
              });
              return true;
            }
            return false;
          },
        },
        view() {
          const syncSelection = () => {
            const { doc, selection } = editor.state;
            const nextIds = new Set<string>();
            if (!selection.empty) {
              doc.nodesBetween(selection.from, selection.to, (node, pos) => {
                if (node.type.name === 'inkWord') {
                  const nodeEnd = pos + node.nodeSize;
                  if (pos >= selection.from && nodeEnd <= selection.to) {
                    const id =
                      typeof node.attrs.id === 'string' ? node.attrs.id : '';
                    if (id.length > 0) {
                      nextIds.add(id);
                    }
                  }
                  return false;
                }
                return true;
              });
            }
            useInkStore.getState().setSelectedWordIds(nextIds);
          };

          syncSelection();
          return {
            update(view, prevState) {
              if (
                !view.state.selection.eq(prevState.selection) ||
                !view.state.doc.eq(prevState.doc)
              ) {
                syncSelection();
              }
            },
            destroy() {
              useInkStore.getState().setSelectedWordIds(new Set<string>());
            },
          };
        },
      }),
    ];
  },
});
