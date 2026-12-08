import {
  mergeAttributes,
  Node,
  ReactNodeViewRenderer,
  textblockTypeInputRule,
} from '@tiptap/react';
import { TodoItemView } from './TodoItemView';

const TODO_INPUT_PATTERN = /^\[( |x)?\]\s$/;

export const TodoItemNode = Node.create({
  name: 'todoItem',
  group: 'block',
  content: 'inline*',
  defining: true,

  addAttributes() {
    return {
      checked: {
        default: false,
        keepOnSplit: false,
        parseHTML: (element: HTMLElement) =>
          element.getAttribute('data-checked') === 'true',
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-checked': String(attributes.checked === true),
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-todo-item]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-todo-item': 'true',
        class: 'sumi-todo',
      }),
      0,
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(TodoItemView);
  },

  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { $from } = editor.state.selection;
        if (
          $from.parent.type.name !== this.name ||
          $from.parent.content.size > 0
        ) {
          return false;
        }
        return editor.commands.setNode('paragraph');
      },
    };
  },

  addInputRules() {
    return [
      textblockTypeInputRule({
        find: TODO_INPUT_PATTERN,
        type: this.type,
        getAttributes: (match) => ({ checked: match[1] === 'x' }),
      }),
    ];
  },
});
