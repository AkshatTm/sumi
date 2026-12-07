import { mergeAttributes, Node, ReactNodeViewRenderer } from '@tiptap/react';
import { createSketchRevAttribute } from './sketchRevAttr';
import { ToggleView } from './ToggleView';

export const ToggleNode = Node.create({
  name: 'toggle',
  group: 'block',
  content: 'block+',
  defining: true,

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
      open: {
        default: true,
        parseHTML: (element: HTMLElement) =>
          element.getAttribute('data-open') !== 'false',
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-open': String(Boolean(attributes.open)),
        }),
      },
      summary: {
        default: 'Toggle',
        parseHTML: (element: HTMLElement) =>
          element.getAttribute('data-summary') ?? 'Toggle',
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-summary':
            typeof attributes.summary === 'string'
              ? attributes.summary
              : 'Toggle',
        }),
      },
      sketchRev: createSketchRevAttribute(),
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-toggle-block="true"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-toggle-block': 'true',
        class: 'sumi-toggle',
      }),
      0,
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ToggleView);
  },
});
