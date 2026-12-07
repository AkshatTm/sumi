import { mergeAttributes, Node, ReactNodeViewRenderer } from '@tiptap/react';
import { CalloutView, normalizeCalloutKind } from './CalloutView';
import { createSketchRevAttribute } from './sketchRevAttr';

export const CalloutNode = Node.create({
  name: 'callout',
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
      kind: {
        default: 'key',
        parseHTML: (element: HTMLElement) =>
          normalizeCalloutKind(element.getAttribute('data-callout-kind')),
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-callout-kind': normalizeCalloutKind(attributes.kind),
        }),
      },
      sketchRev: createSketchRevAttribute(),
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-callout-kind]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        class: 'sumi-callout',
      }),
      0,
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(CalloutView);
  },
});
