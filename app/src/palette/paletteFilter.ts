import { defaultFilter } from 'cmdk';

const TITLE_MATCH_BONUS = 1;
const KEYWORD_MATCH_BONUS = 0.5;
const MIN_FUZZY_SCORE = 0.5;

function searchWords(search: string): string[] {
  return search.toLowerCase().split(/\s+/).filter(Boolean);
}

function splitTokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[\s.:/+_-]+/)
    .filter(Boolean);
}

function titleMatchesEveryWord(title: string, words: string[]): boolean {
  const titleWords = title.toLowerCase().split(/\s+/);
  return words.every((word) =>
    titleWords.some((titleWord) => titleWord.startsWith(word)),
  );
}

function everyWordMatchesPrefix(
  title: string,
  keywords: readonly string[] | undefined,
  words: string[],
): boolean {
  const tokens = [
    ...splitTokens(title),
    ...(keywords ?? []).flatMap((kw) => splitTokens(kw)),
  ];
  return words.every((word) => tokens.some((token) => token.startsWith(word)));
}

function hasContiguousMatch(
  title: string,
  keywords: readonly string[] | undefined,
  needle: string,
): boolean {
  if (title.toLowerCase().includes(needle)) {
    return true;
  }
  return (keywords ?? []).some((kw) => kw.toLowerCase().includes(needle));
}

function isDirectMatch(
  value: string,
  needle: string,
  keywords?: readonly string[],
): boolean {
  if (needle.length === 0) {
    return true;
  }
  if (hasContiguousMatch(value, keywords, needle)) {
    return true;
  }
  const words = searchWords(needle);
  return words.length > 0 && everyWordMatchesPrefix(value, keywords, words);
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
  const needle = search.trim().toLowerCase();
  const words = searchWords(needle);
  if (words.length > 0 && titleMatchesEveryWord(value, words)) {
    return base + TITLE_MATCH_BONUS;
  }
  if (needle.length >= 2) {
    const direct = isDirectMatch(value, needle, keywords);
    if (!direct && base < MIN_FUZZY_SCORE) {
      return 0;
    }
    if (direct) {
      return base + KEYWORD_MATCH_BONUS;
    }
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
  const needle = search.trim().toLowerCase();
  const entries = commands
    .map((command, index) => {
      const keywords = commandKeywords(command);
      const score = paletteFilter(command.title, search, keywords);
      const direct =
        needle.length < 2 || isDirectMatch(command.title, needle, keywords);
      return { command, index, score, direct };
    })
    .filter((entry) => entry.score > 0);

  const directEntries = entries.filter((entry) => entry.direct);
  const pool = directEntries.length > 0 ? directEntries : entries;

  return pool
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.command);
}
