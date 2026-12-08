import { defaultFilter } from 'cmdk';

const TITLE_MATCH_BONUS = 1;

function searchWords(search: string): string[] {
  return search.toLowerCase().split(/\s+/).filter(Boolean);
}

function titleMatchesEveryWord(title: string, words: string[]): boolean {
  const titleWords = title.toLowerCase().split(/\s+/);
  return words.every((word) =>
    titleWords.some((titleWord) => titleWord.startsWith(word)),
  );
}

export function paletteFilter(
  value: string,
  search: string,
  keywords?: string[],
): number {
  const base = defaultFilter(value, search, keywords);
  if (base === 0) {
    return 0;
  }
  const words = searchWords(search);
  if (words.length > 0 && titleMatchesEveryWord(value, words)) {
    return base + TITLE_MATCH_BONUS;
  }
  return base;
}

export interface RankableCommand {
  id: string;
  title: string;
  category: string;
  shortcut: string;
  keywords?: readonly string[] | undefined;
}

export function commandKeywords(command: RankableCommand): string[] {
  return [
    ...(command.keywords ?? []),
    command.shortcut,
    command.id,
    command.category,
  ];
}

export function rankCommands<T extends RankableCommand>(
  commands: readonly T[],
  search: string,
): T[] {
  return commands
    .map((command, index) => ({
      command,
      index,
      score: paletteFilter(command.title, search, commandKeywords(command)),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.command);
}
