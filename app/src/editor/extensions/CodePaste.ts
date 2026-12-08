import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { type Editor, Extension } from '@tiptap/react';
import {
  detectCodeLanguage,
  parseVsCodeClipboardMode,
  type SupportedCodeLang,
} from '../languageDetect';
import { insertCodeBlockWithText } from './BlockActions';
import { looksLikeCode } from './CodePasteHeuristic';

interface PastePromptState {
  from: number;
  to: number;
  language: SupportedCodeLang;
}

interface PendingPaste {
  start: number;
  language: SupportedCodeLang;
}

const pastePromptKey = new PluginKey<PastePromptState | null>('sumiCodePaste');

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta']);

function readEditorData(event: ClipboardEvent | null): string | null {
  const data = event?.clipboardData;
  if (!data) {
    return null;
  }
  return data.getData('vscode-editor-data') || null;
}

function convertPastedRange(editor: Editor, prompt: PastePromptState): void {
  const text = editor.state.doc.textBetween(prompt.from, prompt.to, '\n');
  editor.chain().deleteRange({ from: prompt.from, to: prompt.to }).run();
  insertCodeBlockWithText(editor, text, prompt.language);
}

class PastePromptView {
  private readonly chip: HTMLDivElement;

  constructor() {
    this.chip = document.createElement('div');
    this.chip.className = 'sumi-paste-chip';
    this.chip.setAttribute('role', 'status');
    this.chip.setAttribute('data-testid', 'paste-code-prompt');
    this.chip.textContent = 'Paste as code block?  Enter / Esc';
    this.chip.hidden = true;
    document.body.appendChild(this.chip);
  }

  update(view: EditorView): void {
    const prompt = pastePromptKey.getState(view.state);
    if (!prompt) {
      this.chip.hidden = true;
      return;
    }
    try {
      const coords = view.coordsAtPos(prompt.to);
      this.chip.style.left = `${coords.left}px`;
      this.chip.style.top = `${coords.bottom + 4}px`;
    } catch {
      this.chip.style.left = '0px';
      this.chip.style.top = '0px';
    }
    this.chip.hidden = false;
  }

  destroy(): void {
    this.chip.remove();
  }
}

export const CodePaste = Extension.create({
  name: 'sumiCodePaste',

  addProseMirrorPlugins() {
    const editor = this.editor;
    let pending: PendingPaste | null = null;
    return [
      new Plugin<PastePromptState | null>({
        key: pastePromptKey,
        state: {
          init: () => null,
          apply: (tr, previous, _old, newState) => {
            if (tr.getMeta('uiEvent') === 'paste' && pending !== null) {
              const prompt: PastePromptState = {
                from: tr.mapping.map(pending.start, -1),
                to: newState.selection.to,
                language: pending.language,
              };
              pending = null;
              return prompt;
            }
            if (tr.getMeta('appendedTransaction')) {
              return previous;
            }
            if (
              tr.getMeta(pastePromptKey) === 'dismiss' ||
              tr.docChanged ||
              tr.selectionSet
            ) {
              return null;
            }
            return previous;
          },
        },
        view: () => new PastePromptView(),
        props: {
          handlePaste: (view, event, slice) => {
            pending = null;
            if (view.state.selection.$from.parent.type.name === 'codeBlock') {
              return false;
            }
            const text = slice.content.textBetween(0, slice.content.size, '\n');
            const editorData = readEditorData(event);
            if (!looksLikeCode(text, editorData !== null)) {
              return false;
            }
            pending = {
              start: view.state.selection.from,
              language: detectCodeLanguage(
                text,
                parseVsCodeClipboardMode(editorData),
                'cpp',
              ),
            };
            return false;
          },
          handleKeyDown: (view, event) => {
            const prompt = pastePromptKey.getState(view.state);
            if (!prompt || MODIFIER_KEYS.has(event.key)) {
              return false;
            }
            if (event.key === 'Enter') {
              convertPastedRange(editor, prompt);
              return true;
            }
            view.dispatch(view.state.tr.setMeta(pastePromptKey, 'dismiss'));
            return event.key === 'Escape';
          },
        },
      }),
    ];
  },
});
