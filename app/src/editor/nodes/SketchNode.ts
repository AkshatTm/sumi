import { mergeAttributes, Node, ReactNodeViewRenderer } from '@tiptap/react';
import { SketchView } from './SketchView';

export const SketchNode = Node.create({
  name: 'sketch',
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
      heightLines: {
        default: 4,
        parseHTML: (element: HTMLElement) => {
          const parsed = Number(
            element.getAttribute('data-height-lines') ?? '4',
          );
          return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 4;
        },
        renderHTML: (attributes: Record<string, unknown>) => {
          const parsed = Number(attributes.heightLines ?? 4);
          const heightLines =
            Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 4;
          return { 'data-height-lines': String(heightLines) };
        },
      },
      rev: {
        default: 0,
        parseHTML: (element: HTMLElement) => {
          const parsed = Number(element.getAttribute('data-rev') ?? '0');
          return Number.isFinite(parsed) ? parsed : 0;
        },
        renderHTML: (attributes: Record<string, unknown>) => {
          const parsed = Number(attributes.rev ?? 0);
          return { 'data-rev': String(Number.isFinite(parsed) ? parsed : 0) };
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-sketch-block="true"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const rawLines = Number(node.attrs.heightLines ?? 4);
    const heightLines =
      Number.isFinite(rawLines) && rawLines > 0 ? Math.round(rawLines) : 4;
    return [
      'div',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-sketch-block': 'true',
        'data-testid': 'sketch-block',
        class: 'sumi-sketch-placeholder',
        style: `height: calc(var(--rule-spacing) * ${heightLines})`,
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(SketchView);
  },
});
