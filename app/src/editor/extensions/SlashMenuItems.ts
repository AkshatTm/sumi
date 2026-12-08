export type SlashItemId =
  | 'code'
  | 'cpp'
  | 'python'
  | 'rust'
  | 'callout'
  | 'toggle'
  | 'divider'
  | 'todo'
  | 'image';

export interface SlashItem {
  id: SlashItemId;
  name: string;
  icon: string;
  aliases: readonly string[];
}

export const SLASH_ITEMS: readonly SlashItem[] = [
  { id: 'code', name: 'Code', icon: '</>', aliases: ['code'] },
  { id: 'cpp', name: 'C++', icon: 'C+', aliases: ['cpp', 'c++'] },
  { id: 'python', name: 'Python', icon: 'Py', aliases: ['py', 'python'] },
  { id: 'rust', name: 'Rust', icon: 'Rs', aliases: ['rust', 'rs'] },
  { id: 'callout', name: 'Callout', icon: '!', aliases: ['callout'] },
  { id: 'toggle', name: 'Toggle', icon: '>', aliases: ['toggle'] },
  { id: 'divider', name: 'Divider', icon: '--', aliases: ['divider'] },
  { id: 'todo', name: 'To-do', icon: '[ ]', aliases: ['todo'] },
  { id: 'image', name: 'Image', icon: 'Im', aliases: ['image'] },
];

const SLASH_QUERY_PATTERN = /^\/([a-z+]*)$/i;

export function parseSlashQuery(blockText: string): string | null {
  const match = SLASH_QUERY_PATTERN.exec(blockText);
  return match ? (match[1] ?? '').toLowerCase() : null;
}

function rankItem(item: SlashItem, query: string): number {
  if (item.aliases.includes(query)) {
    return 0;
  }
  if (item.aliases.some((alias) => alias.startsWith(query))) {
    return 1;
  }
  if (item.name.toLowerCase().startsWith(query)) {
    return 2;
  }
  return -1;
}

export function matchSlashItems(query: string): SlashItem[] {
  const normalized = query.trim().toLowerCase();
  if (normalized.length === 0) {
    return [...SLASH_ITEMS];
  }
  return SLASH_ITEMS.map((item, index) => ({
    item,
    index,
    rank: rankItem(item, normalized),
  }))
    .filter((entry) => entry.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.item);
}
