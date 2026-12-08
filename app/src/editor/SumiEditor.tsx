import {
  type Editor,
  EditorContent,
  type JSONContent,
  useEditor,
} from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useEffect, useRef, useState } from 'react';
import { ulid } from 'ulid';
import type { HeadingRecord } from '../ipc/types';
import { extractHeadings } from './extensions/BlockActions';
import { CodePaste } from './extensions/CodePaste';
import { FindHighlight } from './extensions/FindHighlight';
import { PageLinkMark } from './extensions/PageLinkMark';
import { registerSlashHandler, SlashMenu } from './extensions/SlashMenu';
import { UniqueBlockId } from './extensions/UniqueBlockId';
import { CalloutNode } from './nodes/CalloutNode';
import { CodeBlockNode } from './nodes/CodeBlockNode';
import { DividerNode } from './nodes/DividerNode';
import { ImageBlockNode } from './nodes/ImageBlockNode';
import { InkWordNode } from './nodes/InkWordNode';
import { pickAndInsertImage } from './nodes/imageActions';
import { SketchNode } from './nodes/SketchNode';
import { SumiParagraph } from './nodes/SumiParagraph';
import { TodoItemNode } from './nodes/TodoItemNode';
import { ToggleNode } from './nodes/ToggleNode';
import { insertTodo } from './nodes/todoActions';
import './editor.css';

export interface SumiEditorProps {
  pageId: string;
  docJson: string;
  onDocChange: (docJson: string, headings: HeadingRecord[]) => void;
  onEditorReady: (editor: Editor | null) => void;
}

function createFallbackDoc(): JSONContent {
  return {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { id: ulid(), level: 1 },
      },
    ],
  };
}

export function parseDocJson(raw: string): JSONContent {
  if (raw.trim().length === 0) {
    return createFallbackDoc();
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      (parsed as { type?: unknown }).type === 'doc' &&
      Array.isArray((parsed as { content?: unknown }).content) &&
      (parsed as { content: unknown[] }).content.length > 0
    ) {
      return parsed as JSONContent;
    }
    return createFallbackDoc();
  } catch {
    return createFallbackDoc();
  }
}

export function SumiEditor({
  pageId,
  docJson,
  onDocChange,
  onEditorReady,
}: SumiEditorProps) {
  const [initialContent] = useState<JSONContent>(() => parseDocJson(docJson));
  const lastEmittedJsonRef = useRef<string | null>(docJson);
  const onDocChangeRef = useRef(onDocChange);
  onDocChangeRef.current = onDocChange;
  const onEditorReadyRef = useRef(onEditorReady);
  onEditorReadyRef.current = onEditorReady;

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: false,
        blockquote: false,
        bulletList: false,
        orderedList: false,
        listItem: false,
        codeBlock: false,
        horizontalRule: false,
        paragraph: false,
        strike: false,
        italic: false,
        code: false,
        link: false,
        listKeymap: false,
        trailingNode: false,
      }),
      SumiParagraph,
      CodeBlockNode,
      CalloutNode,
      ToggleNode,
      DividerNode,
      SketchNode,
      ImageBlockNode,
      TodoItemNode,
      InkWordNode,
      PageLinkMark,
      FindHighlight,
      UniqueBlockId,
      SlashMenu,
      CodePaste,
    ],
    content: initialContent,
    editorProps: {
      attributes: {
        'data-testid': 'page-body-editor',
        'aria-label': 'Page body',
      },
    },
    onUpdate: ({ editor: activeEditor }) => {
      const nextJson = JSON.stringify(activeEditor.getJSON());
      lastEmittedJsonRef.current = nextJson;
      const headings = extractHeadings(activeEditor.state.doc);
      onDocChangeRef.current(nextJson, headings);
    },
  });

  useEffect(() => {
    const disposers = [
      registerSlashHandler('todo', (target) => void insertTodo(target)),
      registerSlashHandler('image', pickAndInsertImage),
    ];
    return () => {
      for (const dispose of disposers) {
        dispose();
      }
    };
  }, []);

  useEffect(() => {
    onEditorReadyRef.current(editor);
    return () => {
      onEditorReadyRef.current(null);
    };
  }, [editor]);

  useEffect(() => {
    if (!editor) {
      return;
    }
    if (docJson === lastEmittedJsonRef.current) {
      return;
    }
    lastEmittedJsonRef.current = docJson;
    editor.commands.setContent(parseDocJson(docJson), { emitUpdate: false });
  }, [editor, docJson]);

  return (
    <div
      data-testid="sumi-editor"
      data-page-id={pageId}
      className="sumi-editor w-full"
    >
      <EditorContent editor={editor} />
    </div>
  );
}
