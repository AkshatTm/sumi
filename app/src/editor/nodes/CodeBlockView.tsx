import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { cpp } from '@codemirror/lang-cpp';
import { java } from '@codemirror/lang-java';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { rust } from '@codemirror/lang-rust';
import { sql } from '@codemirror/lang-sql';
import {
  bracketMatching,
  type LanguageSupport,
  StreamLanguage,
} from '@codemirror/language';
import { go } from '@codemirror/legacy-modes/mode/go';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { TextSelection } from '@tiptap/pm/state';
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { vscodeDarkInit, vscodeDarkStyle } from '@uiw/codemirror-theme-vscode';
import { useEffect, useRef, useState } from 'react';
import { AnchoredSketchLayer } from '../../draw/AnchoredSketchLayer';
import { CheckIcon, ChevronRightIcon, CopyIcon } from '../../theme/icons';
import {
  CODE_LANG_LABELS,
  normalizeCodeLanguage,
  SUPPORTED_CODE_LANGS,
  type SupportedCodeLang,
} from '../languageDetect';

const COLLAPSE_LINE_THRESHOLD = 25;

const COMMENT_COLOR = '#6a9955';

const FUNCTION_COLOR = '#dcdcaa';

function findStyle(color: string) {
  return vscodeDarkStyle?.find(
    (style) => style.color === color && Array.isArray(style.tag),
  );
}

const commentStyle = findStyle(COMMENT_COLOR);
const functionStyle = findStyle(FUNCTION_COLOR);

const sumiCodeTheme = [
  vscodeDarkInit({
    settings: {
      background: '#14161A',
      gutterBackground: '#14161A',
      fontFamily: 'var(--font-code, "Cascadia Code", Consolas, monospace)',
    },
    styles: [
      ...(commentStyle
        ? [{ tag: commentStyle.tag, color: COMMENT_COLOR, fontStyle: 'italic' }]
        : []),
      ...(functionStyle
        ? [
            {
              tag: functionStyle.tag,
              color: FUNCTION_COLOR,
              fontStyle: 'italic',
            },
          ]
        : []),
      {
        tag: [tags.processingInstruction, tags.meta, tags.macroName],
        color: '#c586c0',
      },
    ],
  }),
  EditorView.lineWrapping,
  EditorView.theme({
    '&': { fontSize: '13.5px', lineHeight: '1.55' },
    '.cm-content': { padding: '10px 0' },
    '.cm-lineNumbers .cm-gutterElement': {
      padding: '0 10px 0 8px',
      minWidth: '28px',
    },
    '.cm-gutters': {
      userSelect: 'none',
      borderRight: '1px solid var(--line)',
      color: 'var(--text-faint)',
    },
    '&.cm-focused': { outline: 'none' },
  }),
];

function getCodeMirrorLanguage(
  lang: SupportedCodeLang,
): LanguageSupport | StreamLanguage<unknown> {
  switch (lang) {
    case 'cpp':
      return cpp();
    case 'rust':
      return rust();
    case 'python':
      return python();
    case 'java':
      return java();
    case 'javascript':
      return javascript({ jsx: true });
    case 'typescript':
      return javascript({ typescript: true, jsx: true });
    case 'sql':
      return sql();
    case 'go':
      return StreamLanguage.define(go);
  }
}

function ensureJsdomDomMeasurementGuards(): void {
  if (typeof Range === 'undefined') {
    return;
  }
  if (typeof Range.prototype.getClientRects !== 'function') {
    Range.prototype.getClientRects = () =>
      ({
        length: 0,
        item: () => null,
        [Symbol.iterator]: function* () {},
      }) as unknown as DOMRectList;
  }
  if (typeof Range.prototype.getBoundingClientRect !== 'function') {
    Range.prototype.getBoundingClientRect = () =>
      ({
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        toJSON: () => ({}),
      }) as DOMRect;
  }
}

function computeTextDiff(
  prevText: string,
  nextText: string,
): { start: number; prevEnd: number; nextEnd: number } {
  let start = 0;
  while (
    start < prevText.length &&
    start < nextText.length &&
    prevText[start] === nextText[start]
  ) {
    start += 1;
  }
  let prevEnd = prevText.length;
  let nextEnd = nextText.length;
  while (
    prevEnd > start &&
    nextEnd > start &&
    prevText[prevEnd - 1] === nextText[nextEnd - 1]
  ) {
    prevEnd -= 1;
    nextEnd -= 1;
  }
  return { start, prevEnd, nextEnd };
}

export function CodeBlockView({
  editor,
  node,
  getPos,
  updateAttributes,
}: ReactNodeViewProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const cmViewRef = useRef<EditorView | null>(null);
  const languageCompartmentRef = useRef(new Compartment());
  const syncingFromPmRef = useRef(false);
  const latestRef = useRef({ editor, node, getPos });
  latestRef.current = { editor, node, getPos };

  const [copied, setCopied] = useState(false);

  const blockId = typeof node.attrs.id === 'string' ? node.attrs.id : '';
  const sketchRev = Number(node.attrs.sketchRev ?? 0);
  const language =
    normalizeCodeLanguage(
      typeof node.attrs.language === 'string' ? node.attrs.language : 'cpp',
    ) ?? 'cpp';
  const collapsed = Boolean(node.attrs.collapsed);
  const codeText = node.textContent;
  const lineCount = Math.max(1, codeText.split('\n').length);
  const isCollapsible = lineCount > COLLAPSE_LINE_THRESHOLD;
  const isCollapsed = isCollapsible && collapsed;

  useEffect(() => {
    const parent = hostRef.current;
    if (!parent) {
      return;
    }

    ensureJsdomDomMeasurementGuards();

    const languageCompartment = languageCompartmentRef.current;
    const initialLanguage =
      normalizeCodeLanguage(
        typeof latestRef.current.node.attrs.language === 'string'
          ? latestRef.current.node.attrs.language
          : 'cpp',
      ) ?? 'cpp';

    const state = EditorState.create({
      doc: latestRef.current.node.textContent,
      extensions: [
        lineNumbers(),
        bracketMatching(),
        keymap.of([indentWithTab, ...defaultKeymap]),
        sumiCodeTheme,
        languageCompartment.of(getCodeMirrorLanguage(initialLanguage)),
        EditorView.updateListener.of((update) => {
          if (update.focusChanged && update.view.hasFocus) {
            const pos = latestRef.current.getPos();
            if (typeof pos === 'number') {
              const pmEditor = latestRef.current.editor;
              const pmState = pmEditor.state;
              const targetPos = Math.min(pos + 1, pmState.doc.content.size);
              const nextSel = TextSelection.near(
                pmState.doc.resolve(targetPos),
              );
              if (!pmState.selection.eq(nextSel)) {
                pmEditor.view.dispatch(
                  pmState.tr
                    .setSelection(nextSel)
                    .setMeta('addToHistory', false),
                );
              }
            }
          }

          if (!update.docChanged || syncingFromPmRef.current) {
            return;
          }

          const nextText = update.state.doc.toString();
          const pmNode = latestRef.current.node;
          const pos = latestRef.current.getPos();
          if (typeof pos !== 'number' || nextText === pmNode.textContent) {
            return;
          }

          const { start, prevEnd, nextEnd } = computeTextDiff(
            pmNode.textContent,
            nextText,
          );
          const from = pos + 1 + start;
          const to = pos + 1 + prevEnd;
          const inserted = nextText.slice(start, nextEnd);
          const { state: pmState, view: pmView } = latestRef.current.editor;
          const tr = pmState.tr;
          if (inserted.length > 0) {
            tr.insertText(inserted, from, to);
          } else {
            tr.delete(from, to);
          }
          pmView.dispatch(tr);
        }),
      ],
    });

    const view = new EditorView({ state, parent });
    cmViewRef.current = view;

    return () => {
      view.destroy();
      cmViewRef.current = null;
    };
  }, []);

  useEffect(() => {
    const focusWhenSelectionEntersBlock = () => {
      const cmView = cmViewRef.current;
      const {
        editor: pmEditor,
        node: pmNode,
        getPos: pmGetPos,
      } = latestRef.current;
      const pos = pmGetPos();
      if (!cmView || cmView.hasFocus || typeof pos !== 'number') {
        return;
      }
      const focusDropped =
        document.activeElement === null ||
        document.activeElement === document.body;
      if (!pmEditor.view.hasFocus() && !focusDropped) {
        return;
      }
      const { from } = pmEditor.state.selection;
      const contentStart = pos + 1;
      const contentEnd = pos + pmNode.nodeSize - 1;
      if (from < contentStart || from > contentEnd) {
        return;
      }
      const offset = Math.min(from - contentStart, cmView.state.doc.length);
      cmView.dispatch({ selection: { anchor: offset } });
      cmView.focus();
    };
    editor.on('selectionUpdate', focusWhenSelectionEntersBlock);
    focusWhenSelectionEntersBlock();
    return () => {
      editor.off('selectionUpdate', focusWhenSelectionEntersBlock);
    };
  }, [editor]);

  useEffect(() => {
    const view = cmViewRef.current;
    if (!view) {
      return;
    }
    view.dispatch({
      effects: languageCompartmentRef.current.reconfigure(
        getCodeMirrorLanguage(language),
      ),
    });
  }, [language]);

  useEffect(() => {
    const view = cmViewRef.current;
    if (!view) {
      return;
    }
    const currentText = view.state.doc.toString();
    if (currentText === codeText) {
      return;
    }
    const { start, prevEnd, nextEnd } = computeTextDiff(currentText, codeText);
    syncingFromPmRef.current = true;
    try {
      view.dispatch({
        changes: {
          from: start,
          to: prevEnd,
          insert: codeText.slice(start, nextEnd),
        },
      });
    } finally {
      syncingFromPmRef.current = false;
    }
  }, [codeText]);

  const handleCopy = async () => {
    const textToCopy = cmViewRef.current
      ? cmViewRef.current.state.doc.toString()
      : codeText;
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === 'function'
    ) {
      try {
        await navigator.clipboard.writeText(textToCopy);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1200);
      } catch {
        setCopied(false);
      }
    }
  };

  return (
    <NodeViewWrapper
      data-testid="code-block-node"
      data-block-id={blockId}
      data-language={language}
      data-collapsed={String(isCollapsed)}
      className={`group sumi-codeblock${isCollapsed ? ' sumi-codeblock-collapsed' : ''}`}
    >
      <div
        contentEditable={false}
        data-testid="codeblock-header"
        className="sumi-codeblock-header h-[32px] px-2.5 flex items-center gap-2 border-b border-[var(--line-strong)]"
      >
        <select
          data-testid="codeblock-lang-select"
          aria-label="Code language"
          value={language}
          onChange={(event) => {
            const nextLang = normalizeCodeLanguage(event.target.value) ?? 'cpp';
            updateAttributes({ language: nextLang });
          }}
          className="sumi-codeblock-lang"
        >
          {SUPPORTED_CODE_LANGS.map((langOption) => (
            <option key={langOption} value={langOption}>
              {CODE_LANG_LABELS[langOption]}
            </option>
          ))}
        </select>

        <span className="px-1.5 py-0.5 rounded-[4px] bg-[var(--bg-code)] border border-[var(--line)] text-[11px] tabular-nums text-[var(--text-faint)]">
          {lineCount} lines
        </span>

        <span className="sumi-codeblock-spacer" />

        <button
          type="button"
          data-testid="codeblock-copy-btn"
          onClick={() => void handleCopy()}
          style={copied ? { color: 'var(--saved)' } : undefined}
          className="sumi-codeblock-action inline-flex items-center gap-1.5 tabular-nums transition-[color,background-color,transform] duration-[160ms] active:scale-[0.97]"
        >
          {copied ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>

        {isCollapsible && (
          <button
            type="button"
            data-testid="codeblock-collapse-toggle"
            aria-expanded={!isCollapsed}
            aria-label={isCollapsed ? 'Expand code' : 'Collapse code'}
            onClick={() => updateAttributes({ collapsed: !collapsed })}
            className="sumi-codeblock-action inline-flex items-center gap-1 transition-[color,background-color,transform] duration-[160ms] active:scale-[0.97]"
          >
            <ChevronRightIcon
              size={12}
              style={{
                transform: isCollapsed ? 'rotate(0deg)' : 'rotate(90deg)',
                transitionTimingFunction: 'var(--ease-atelier)',
              }}
              className="transition-transform duration-[140ms]"
            />
            <span>{isCollapsed ? 'Expand' : 'Collapse'}</span>
          </button>
        )}
      </div>

      <div
        ref={hostRef}
        data-testid="codeblock-cm-host"
        className="sumi-codeblock-body"
      />

      <AnchoredSketchLayer blockId={blockId} rev={sketchRev} />

      {isCollapsible && (
        <div
          contentEditable={false}
          data-testid="codeblock-collapse-bar"
          className="border-t border-[var(--line-strong)] bg-[var(--bg-code-head)] px-3 py-1.5 flex items-center justify-between text-[12px]"
        >
          <span className="text-[var(--text-faint)] tabular-nums">
            {lineCount} lines
          </span>
          <button
            type="button"
            data-testid="codeblock-collapse-btn"
            onClick={() => updateAttributes({ collapsed: !collapsed })}
            className="px-2 py-0.5 rounded-[5px] border border-[var(--line-strong)] bg-[var(--bg-code)] text-[12px] tabular-nums text-[var(--accent)] hover:text-[var(--text)] transition-[color,transform] duration-[140ms] active:scale-[0.97] cursor-pointer"
          >
            {isCollapsed ? `Show all (${lineCount} lines)` : 'Collapse'}
          </button>
        </div>
      )}
    </NodeViewWrapper>
  );
}
