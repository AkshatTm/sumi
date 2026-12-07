import { mergeAttributes, Node } from '@tiptap/react';
import { createSketchRevAttribute } from './sketchRevAttr';

export const DividerNode = Node.create({
  name: 'divider',
  group: 'block',
  atom: true,
  selectable: true,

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
      sketchRev: createSketchRevAttribute(),
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-divider="true"]' }, { tag: 'hr' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-divider': 'true',
        'data-testid': 'divider-block',
        class: 'sumi-divider',
      }),
      ['hr', { class: 'sumi-divider-rule' }],
    ];
  },
});
