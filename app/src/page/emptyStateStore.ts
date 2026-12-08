import { create } from 'zustand';
import { getSettings, setSetting } from '../ipc/client';

export const EMPTY_STATE_SETTING_KEY = 'emptyStateDismissed';

export interface EmptyStateState {
  dismissed: boolean;
  load: () => Promise<void>;
  dismiss: () => Promise<void>;
  reset: () => void;
}

export const useEmptyStateStore = create<EmptyStateState>((set) => ({
  dismissed: false,
  load: async () => {
    const settings = await getSettings();
    set({ dismissed: settings[EMPTY_STATE_SETTING_KEY] === '1' });
  },
  dismiss: async () => {
    set({ dismissed: true });
    await setSetting(EMPTY_STATE_SETTING_KEY, '1');
  },
  reset: () => set({ dismissed: false }),
}));

interface DocNode {
  type?: string;
  content?: DocNode[];
}

export function isDocEmpty(docJson: string): boolean {
  try {
    const parsed = JSON.parse(docJson) as DocNode;
    const blocks = parsed.content ?? [];
    return blocks.every(
      (block) =>
        block.type === 'paragraph' &&
        (block.content === undefined || block.content.length === 0),
    );
  } catch {
    return true;
  }
}
