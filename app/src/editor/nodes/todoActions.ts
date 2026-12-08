import type { Editor } from '@tiptap/react';

export function insertTodo(editor: Editor): boolean {
  return editor.chain().focus().setNode('todoItem', { checked: false }).run();
}

export function toggleTodo(editor: Editor): boolean {
  const parent = editor.state.selection.$from.parent;
  if (parent.type.name === 'todoItem') {
    return editor
      .chain()
      .focus()
      .updateAttributes('todoItem', { checked: parent.attrs.checked !== true })
      .run();
  }
  if (parent.type.name === 'paragraph') {
    return insertTodo(editor);
  }
  return false;
}
