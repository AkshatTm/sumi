import { type EditorState, Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { type Editor, Extension } from '@tiptap/react';
import {
  insertCallout,
  insertCodeBlockWithText,
  insertDivider,
  insertToggle,
} from './BlockActions';
import {
  matchSlashItems,
  parseSlashQuery,
  type SlashItem,
  type SlashItemId,
} from './SlashMenuItems';

export type SlashHandler = (editor: Editor) => void;

const slashHandlers = new Map<SlashItemId, SlashHandler>();

export function registerSlashHandler(
  id: SlashItemId,
  handler: SlashHandler,
): () => void {
  slashHandlers.set(id, handler);
  return () => {
    if (slashHandlers.get(id) === handler) {
      slashHandlers.delete(id);
    }
  };
}

const BUILT_IN_ACTIONS: Partial<Record<SlashItemId, SlashHandler>> = {
  code: (editor) => void insertCodeBlockWithText(editor, '', 'cpp'),
  cpp: (editor) => void insertCodeBlockWithText(editor, '', 'cpp'),
  python: (editor) => void insertCodeBlockWithText(editor, '', 'python'),
  rust: (editor) => void insertCodeBlockWithText(editor, '', 'rust'),
  callout: (editor) => void insertCallout(editor, 'note'),
  toggle: (editor) => void insertToggle(editor),
  divider: (editor) => void insertDivider(editor),
};

function actionFor(id: SlashItemId): SlashHandler | undefined {
  return BUILT_IN_ACTIONS[id] ?? slashHandlers.get(id);
}

export function availableSlashItems(query: string): SlashItem[] {
  return matchSlashItems(query).filter(
    (item) => actionFor(item.id) !== undefined,
  );
}

interface SlashState {
  active: boolean;
  from: number;
  to: number;
  query: string;
  selected: number;
  items: SlashItem[];
  dismissedFrom: number | null;
}

interface SlashMeta {
  selected?: number;
  dismiss?: boolean;
}

const slashKey = new PluginKey<SlashState>('sumiSlashMenu');

const IDLE_STATE: SlashState = {
  active: false,
  from: 0,
  to: 0,
  query: '',
  selected: 0,
  items: [],
  dismissedFrom: null,
};

function detectRange(
  state: EditorState,
): { from: number; to: number; query: string } | null {
  const { selection } = state;
  if (!selection.empty) {
    return null;
  }
  const { $from } = selection;
  if (
    $from.depth !== 1 ||
    $from.parent.type.name !== 'paragraph' ||
    $from.parentOffset !== $from.parent.content.size
  ) {
    return null;
  }
  const query = parseSlashQuery($from.parent.textContent);
  if (query === null) {
    return null;
  }
  return { from: $from.start(), to: $from.pos, query };
}

function nextState(
  previous: SlashState,
  state: EditorState,
  meta: SlashMeta | undefined,
): SlashState {
  const range = detectRange(state);
  if (range === null) {
    return IDLE_STATE;
  }
  const dismissedFrom =
    meta?.dismiss === true ? range.from : previous.dismissedFrom;
  const items = availableSlashItems(range.query);
  const sameQuery = previous.active && previous.query === range.query;
  const requested = meta?.selected ?? (sameQuery ? previous.selected : 0);
  const selected = Math.max(0, Math.min(requested, items.length - 1));
  return {
    active: items.length > 0 && dismissedFrom !== range.from,
    from: range.from,
    to: range.to,
    query: range.query,
    selected,
    items,
    dismissedFrom,
  };
}

function runItem(editor: Editor, state: SlashState, item: SlashItem): void {
  const action = actionFor(item.id);
  if (!action) {
    return;
  }
  editor.chain().deleteRange({ from: state.from, to: state.to }).run();
  action(editor);
  editor.view.focus();
}

class SlashMenuView {
  private readonly root: HTMLDivElement;

  constructor(private readonly editor: Editor) {
    this.root = document.createElement('div');
    this.root.className = 'sumi-slash-menu';
    this.root.setAttribute('role', 'listbox');
    this.root.setAttribute('data-testid', 'slash-menu');
    this.root.hidden = true;
    document.body.appendChild(this.root);
  }

  update(view: EditorView): void {
    const state = slashKey.getState(view.state) ?? IDLE_STATE;
    if (!state.active) {
      this.root.hidden = true;
      return;
    }
    this.render(state);
    this.position(view, state);
    this.root.hidden = false;
  }

  destroy(): void {
    this.root.remove();
  }

  private render(state: SlashState): void {
    this.root.replaceChildren(
      ...state.items.map((item, index) => this.renderRow(state, item, index)),
    );
  }

  private renderRow(
    state: SlashState,
    item: SlashItem,
    index: number,
  ): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'sumi-slash-row';
    row.setAttribute('role', 'option');
    row.setAttribute('data-slash-id', item.id);
    row.setAttribute('aria-selected', String(index === state.selected));
    const icon = document.createElement('span');
    icon.className = 'sumi-slash-icon';
    icon.textContent = item.icon;
    const name = document.createElement('span');
    name.className = 'sumi-slash-name';
    name.textContent = item.name;
    const alias = document.createElement('span');
    alias.className = 'sumi-slash-alias';
    alias.textContent = `/${item.aliases[0] ?? item.id}`;
    row.append(icon, name, alias);
    row.addEventListener('mousedown', (event) => {
      event.preventDefault();
      runItem(this.editor, state, item);
    });
    return row;
  }

  private position(view: EditorView, state: SlashState): void {
    try {
      const coords = view.coordsAtPos(state.to);
      this.root.style.left = `${coords.left}px`;
      this.root.style.top = `${coords.bottom + 4}px`;
    } catch {
      this.root.style.left = '0px';
      this.root.style.top = '0px';
    }
  }
}

export const SlashMenu = Extension.create({
  name: 'sumiSlashMenu',

  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin<SlashState>({
        key: slashKey,
        state: {
          init: () => IDLE_STATE,
          apply: (tr, previous, _old, newState) =>
            nextState(
              previous,
              newState,
              tr.getMeta(slashKey) as SlashMeta | undefined,
            ),
        },
        view: () => new SlashMenuView(editor),
        props: {
          handleKeyDown: (view, event) => {
            const state = slashKey.getState(view.state);
            if (!state?.active) {
              return false;
            }
            const count = state.items.length;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              const step = event.key === 'ArrowDown' ? 1 : -1;
              const selected = (state.selected + step + count) % count;
              view.dispatch(view.state.tr.setMeta(slashKey, { selected }));
              return true;
            }
            if (event.key === 'Escape') {
              view.dispatch(view.state.tr.setMeta(slashKey, { dismiss: true }));
              return true;
            }
            if (event.key === 'Enter' || event.key === 'Tab') {
              const item = state.items[state.selected];
              if (item) {
                runItem(editor, state, item);
              }
              return true;
            }
            return false;
          },
        },
      }),
    ];
  },
});
