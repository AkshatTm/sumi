const KEYWORD_LINE =
  /(^|\s)(#include\b|#define\b|def\s+\w+\s*\(|class\s+\w+|fn\s+\w+|function\s+\w+|import\s+[\w{*]|from\s+\w+\s+import\b|const\s+\w+\s*=|let\s+\w+\s*=|var\s+\w+\s*=|public\s|private\s|return\b.*;|=>|std::|\bfor\s*\(|\bwhile\s*\(|\bif\s*\()/;

const STRUCTURE_CHARS = /[{};]\s*$|^\s*[{}]|\)\s*\{/;

const INDENTED_LINE = /^(\t| {2,})\S/;

export function looksLikeCode(text: string, hasEditorData = false): boolean {
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) {
    return false;
  }
  if (hasEditorData) {
    return true;
  }
  const structureLines = lines.filter((line) => STRUCTURE_CHARS.test(line));
  const keywordLines = lines.filter((line) => KEYWORD_LINE.test(line));
  const indentedLines = lines.filter((line) => INDENTED_LINE.test(line));
  const signals = [
    structureLines.length >= 1,
    keywordLines.length >= 1,
    indentedLines.length >= 1,
  ].filter(Boolean).length;
  return signals >= 2;
}
