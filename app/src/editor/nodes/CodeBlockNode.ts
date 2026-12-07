import {
  mergeAttributes,
  Node,
  type NodeViewRendererProps,
  ReactNodeView,
  type ReactNodeViewProps,
  type ReactNodeViewRendererOptions,
} from '@tiptap/react';
import type { ComponentType } from 'react';
import { normalizeCodeLanguage } from '../languageDetect';
import { CodeBlockView } from './CodeBlockView';
import { createSketchRevAttribute } from './sketchRevAttr';

class CodeMirrorNodeView extends ReactNodeView<
  HTMLElement,
  ComponentType<ReactNodeViewProps>
> {
  constructor(
    component: ComponentType<ReactNodeViewProps>,
    props: NodeViewRendererProps,
    options?: Partial<ReactNodeViewRendererOptions>,
  ) {
    super(component, props, options);
    if (this.contentDOMElement) {
      this.contentDOMElement.remove();
      this.contentDOMElement = null;
    }
  }

  override get contentDOM(): HTMLElement | null {
    return null;
  }

  override stopEvent(event: Event): boolean {
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest('.cm-editor, select, button') !== null
    ) {
      return true;
    }
    return false;
  }

  override ignoreMutation(): boolean {
    return true;
  }
}

export const CodeBlockNode = Node.create({
  name: 'codeBlock',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,
  isolating: true,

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
      language: {
        default: 'cpp',
        parseHTML: (element: HTMLElement) =>
          normalizeCodeLanguage(element.getAttribute('data-language')) ?? 'cpp',
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-language':
            normalizeCodeLanguage(
              typeof attributes.language === 'string'
                ? attributes.language
                : 'cpp',
            ) ?? 'cpp',
        }),
      },
      collapsed: {
        default: false,
        parseHTML: (element: HTMLElement) =>
          element.getAttribute('data-collapsed') === 'true',
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-collapsed': String(Boolean(attributes.collapsed)),
        }),
      },
      sketchRev: createSketchRevAttribute(),
    };
  },

  parseHTML() {
    return [{ tag: 'pre', preserveWhitespace: 'full' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'pre',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-code-block': 'true',
      }),
      ['code', 0],
    ];
  },

  addNodeView() {
    return (props) => {
      const editorWithContent = props.editor as unknown as {
        contentComponent?: unknown;
      };
      if (!editorWithContent.contentComponent) {
        return {
          dom: document.createElement('pre'),
          contentDOM: null,
          update: () => false,
          destroy: () => {},
          selectNode: () => {},
          deselectNode: () => {},
          stopEvent: () => false,
          ignoreMutation: () => true,
        };
      }
      return new CodeMirrorNodeView(CodeBlockView, props);
    };
  },
});
