import type { CommandDefinition } from '../app/commands';
import keymapJson from '../app/keymap.default.json';
import { useModeStore } from '../stores/modeStore';

const KEYMAP: Readonly<Record<string, string>> = keymapJson;

export const PEN_COMMANDS: readonly CommandDefinition[] = [
  {
    id: 'mode.toggleHand',
    title: 'Toggle Hand Mode',
    category: 'Modes',
    shortcut: KEYMAP['mode.toggleHand'] ?? '',
    keywords: ['hand', 'write', 'pointer', 'pan', 'pen'],
    when: (ctx) => !ctx.overlayOpen,
    run: () => {
      useModeStore.getState().toggleHandMode();
    },
  },
];
