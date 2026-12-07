import { mergeAttributes, Node } from '@tiptap/react';
import { clampSizeLevel } from '../../stores/sizeStore';
import { createSketchRevAttribute } from './sketchRevAttr';

export const SumiParagraph = Node.create({
  name: 'paragraph',
  priority: 1000,
  group: 'block',
  content: 'inline*',

  addAttributes() {
    return {
      id: {
        default: null,
        parseHTML: (element: HTMLElement) =>
          element.getAttribute('data-block-id'),
        renderHTML: (attributes: Record<string, unknown>) =>
          typeof attributes.id === 'string' && attributes.id.length > 0
            ? { 'data-block-id': attributes.id }
            : {},
      },
      level: {
        default: 1,
        parseHTML: (element: HTMLElement) => {
          const raw = Number(element.getAttribute('data-size-level') ?? '1');
          return Number.isFinite(raw) ? clampSizeLevel(raw) : 1;
        },
        renderHTML: (attributes: Record<string, unknown>) => {
          const raw = Number(attributes.level ?? 1);
          const level = Number.isFinite(raw) ? clampSizeLevel(raw) : 1;
          return { 'data-size-level': String(level) };
        },
      },
      sketchRev: createSketchRevAttribute(),
    };
  },

  parseHTML() {
    return [{ tag: 'p' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'p',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        class: 'sumi-paragraph',
      }),
      0,
    ];
  },
});
