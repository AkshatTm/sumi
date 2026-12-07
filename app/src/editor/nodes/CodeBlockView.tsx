import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { cpp } from '@codemirror/lang-cpp';
import { java } from '@codemirror/lang-java';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { rust } from '@codemirror/lang-rust';
import { sql } from '@codemirror/lang-sql';
import {
  bracketMatching,
  defaultHighlightStyle,
  HighlightStyle,
  type LanguageSupport,
  StreamLanguage,
  syntaxHighlighting,
} from '@codemirror/language';
import { go } from '@codemirror/legacy-modes/mode/go';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import { TextSelection } from '@tiptap/pm/state';
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { useEffect, useRef, useState } from 'react';
import { AnchoredSketchLayer } from '../../draw/AnchoredSketchLayer';
import {
  CODE_LANG_LABELS,
  normalizeCodeLanguage,
  SUPPORTED_CODE_LANGS,
  type SupportedCodeLang,
} from '../languageDetect';

const COLLAPSE_LINE_THRESHOLD = 25;

const DARK_COLOR_MAP: Record<string, string> = {
  '#404740': '#8B8F96',
  '#708': '#B48EF2',
  '#219': '#F2B35B',
  '#164': '#7EC699',
  '#a11': '#98C379',
  '#e40': '#F2B35B',
  '#00f': '#6EA8FE',
  '#30a': '#E6E6E3',
  '#085': '#F2B35B',
  '#167': '#F2B35B',
  '#256': '#6EA8FE',
  '#00c': '#6EA8FE',
  '#940': '#8B8F96',
  '#f00': '#F2777A',
};

const sumiHighlightStyle = HighlightStyle.define(
  defaultHighlightStyle.specs.map((spec) => {
    const rawColor = typeof spec.color === 'string' ? spec.color : null;
    if (rawColor === null) {
      return spec;
    }
    return {
      ...spec,
      color: DARK_COLOR_MAP[rawColor] ?? '#E6E6E3',
    };
  }),
  { themeType: 'dark' },
);

const sumiCodeTheme = EditorView.theme(
  {
    '&': {
      backgroundColor: '#101114',
      color: '#E6E6E3',
      fontFamily: 'var(--font-code)',
      fontSize: '13.5px',
      lineHeight: '1.55',
    },
    '.cm-content': {
      fontFamily: 'var(--font-code)',
      padding: '10px 0',
      caretColor: '#6EA8FE',
    },
    '.cm-gutters': {
      backgroundColor: '#101114',
      color: '#5A5E66',
      borderRight: '1px solid #25282D',
      userSelect: 'none',
    },
    '.cm-lineNumbers .cm-gutterElement': {
      padding: '0 10px 0 8px',
      minWidth: '28px',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(255, 255, 255, 0.03)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'rgba(255, 255, 255, 0.03)',
      color: '#8B8F96',
    },
    '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': {
      backgroundColor: 'rgba(110, 168, 254, 0.22)',
    },
    '.cm-cursor': {
      borderLeftColor: '#6EA8FE',
    },
    '&.cm-focused': {
      outline: 'none',
    },
  },
  { dark: true },
);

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
        syntaxHighlighting(sumiHighlightStyle),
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
        className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-100 absolute top-2 right-2 z-10 flex items-center gap-1.5"
      >
        <select
          data-testid="codeblock-lang-select"
          aria-label="Code language"
          value={language}
          onChange={(event) => {
            const nextLang = normalizeCodeLanguage(event.target.value) ?? 'cpp';
            updateAttributes({ language: nextLang });
          }}
          className="h-[24px] px-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] text-[var(--text-muted)] hover:text-[var(--text)]"
        >
          {SUPPORTED_CODE_LANGS.map((langOption) => (
            <option key={langOption} value={langOption}>
              {CODE_LANG_LABELS[langOption]}
            </option>
          ))}
        </select>

        <button
          type="button"
          data-testid="codeblock-copy-btn"
          onClick={() => void handleCopy()}
          className="h-[24px] px-2 rounded-[6px] border border-[var(--line)] bg-[var(--bg-raised)] text-[12px] text-[var(--text-muted)] hover:text-[var(--text)]"
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>

      <div
        ref={hostRef}
        data-testid="codeblock-cm-host"
        className="rounded-[8px] overflow-hidden"
      />

      <AnchoredSketchLayer blockId={blockId} rev={sketchRev} />

      {isCollapsible && (
        <div
          contentEditable={false}
          data-testid="codeblock-collapse-bar"
          className="border-t border-[var(--line)] bg-[var(--bg-raised)] px-3 py-1 flex items-center justify-between text-[12px]"
        >
          <span className="text-[var(--text-faint)]">{lineCount} lines</span>
          <button
            type="button"
            data-testid="codeblock-collapse-btn"
            onClick={() => updateAttributes({ collapsed: !collapsed })}
            className="px-2 py-0.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-code)] text-[12px] text-[var(--accent)] hover:text-[var(--text)]"
          >
            {isCollapsed ? `Show all (${lineCount} lines)` : 'Collapse'}
          </button>
        </div>
      )}
    </NodeViewWrapper>
  );
}
