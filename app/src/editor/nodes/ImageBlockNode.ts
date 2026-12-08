import { Plugin, PluginKey } from '@tiptap/pm/state';
import { mergeAttributes, Node, ReactNodeViewRenderer } from '@tiptap/react';
import { ImageBlockView } from './ImageBlockView';
import { IMAGE_MIME_TYPES, insertImageBlob } from './imageActions';

const imagePasteKey = new PluginKey('sumiImagePaste');

function firstImageFile(event: ClipboardEvent): File | null {
  const files = event.clipboardData?.files;
  if (!files) {
    return null;
  }
  for (const file of Array.from(files)) {
    if (IMAGE_MIME_TYPES.includes(file.type)) {
      return file;
    }
  }
  return null;
}

export const ImageBlockNode = Node.create({
  name: 'image',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      imageId: {
        default: null,
        parseHTML: (element: HTMLElement) =>
          element.getAttribute('data-image-id'),
        renderHTML: (attributes: Record<string, unknown>) =>
          typeof attributes.imageId === 'string'
            ? { 'data-image-id': attributes.imageId }
            : {},
      },
      width: {
        default: null,
        parseHTML: (element: HTMLElement) => {
          const parsed = Number(element.getAttribute('data-width'));
          return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
        },
        renderHTML: (attributes: Record<string, unknown>) =>
          typeof attributes.width === 'number'
            ? { 'data-width': String(attributes.width) }
            : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-image-block]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-image-block': 'true',
        class: 'sumi-image-block',
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ImageBlockView);
  },

  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        key: imagePasteKey,
        props: {
          handlePaste: (_view, event) => {
            const file = firstImageFile(event);
            if (file === null) {
              return false;
            }
            event.preventDefault();
            void insertImageBlob(editor, file);
            return true;
          },
        },
      }),
    ];
  },
});
