import hljs from 'highlight.js/lib/core';
import { describe, expect, it } from 'vitest';
import {
  detectCodeLanguage,
  parseVsCodeClipboardMode,
  SUPPORTED_CODE_LANGS,
} from '../src/editor/languageDetect';

describe('languageDetect (BL-02, BL-03)', () => {
  it('registers only the 8 supported languages in highlight.js core', () => {
    expect(hljs.listLanguages().sort()).toEqual(
      [...SUPPORTED_CODE_LANGS].sort(),
    );
  });

  it('parses vscode-editor-data clipboard JSON cleanly', () => {
    expect(parseVsCodeClipboardMode('{"mode":"rust"}')).toBe('rust');
    expect(
      parseVsCodeClipboardMode('  {"version":1,"mode":"typescript"}  '),
    ).toBe('typescript');
    expect(parseVsCodeClipboardMode(null)).toBeNull();
    expect(parseVsCodeClipboardMode('')).toBeNull();
    expect(parseVsCodeClipboardMode('not-json')).toBeNull();
    expect(parseVsCodeClipboardMode('{"mode":""}')).toBeNull();
    expect(parseVsCodeClipboardMode('{"other":"cpp"}')).toBeNull();
  });

  it('prioritizes VS Code hint and normalizes common aliases', () => {
    const pyCode = 'def quicksort(arr):\n    return arr';
    expect(detectCodeLanguage(pyCode, 'c++', 'python')).toBe('cpp');
    expect(detectCodeLanguage(pyCode, 'c', 'python')).toBe('cpp');
    expect(detectCodeLanguage(pyCode, 'rs', 'cpp')).toBe('rust');
    expect(detectCodeLanguage('int x = 0;', 'py', 'cpp')).toBe('python');
    expect(detectCodeLanguage('int x = 0;', 'js', 'cpp')).toBe('javascript');
    expect(detectCodeLanguage('int x = 0;', 'ts', 'cpp')).toBe('typescript');
    expect(detectCodeLanguage('int x = 0;', 'golang', 'cpp')).toBe('go');
    expect(detectCodeLanguage('int x = 0;', 'postgresql', 'cpp')).toBe('sql');
    expect(detectCodeLanguage('int x = 0;', 'java', 'cpp')).toBe('java');
  });

  it('auto-detects across the 8 supported languages when no VS Code hint is present', () => {
    expect(
      detectCodeLanguage(
        '#include <vector>\n#include <iostream>\nint main() { std::vector<int> v; return 0; }',
        null,
        'python',
      ),
    ).toBe('cpp');

    expect(
      detectCodeLanguage(
        'fn main() {\n  let mut nums: Vec<i32> = vec![1, 2, 3];\n  println!("{:?}", nums);\n}',
        null,
        'cpp',
      ),
    ).toBe('rust');

    expect(
      detectCodeLanguage(
        'def partition(arr, low, high):\n    pivot = arr[high]\n    for j in range(low, high):\n        pass\n    return low',
        null,
        'cpp',
      ),
    ).toBe('python');

    expect(
      detectCodeLanguage(
        'import java.util.ArrayList;\nimport java.util.List;\npublic class Solution {\n  public static void main(String[] args) {\n    List<Integer> list = new ArrayList<>();\n    System.out.println(list.size());\n  }\n}',
        null,
        'cpp',
      ),
    ).toBe('java');

    expect(
      detectCodeLanguage(
        'interface PartitionResult {\n  pivotIndex: number;\n  items: readonly string[];\n}\nfunction sort(arr: number[]): number[] {\n  return arr;\n}',
        null,
        'cpp',
      ),
    ).toBe('typescript');

    expect(
      detectCodeLanguage(
        'export default function handler(req, res) {\n  const items = req.body?.items ?? [];\n  console.log(items);\n  return items;\n}',
        null,
        'cpp',
      ),
    ).toBe('javascript');

    expect(
      detectCodeLanguage(
        'SELECT id, title FROM pages WHERE deleted_at IS NULL ORDER BY sort_key ASC;',
        null,
        'cpp',
      ),
    ).toBe('sql');

    expect(
      detectCodeLanguage(
        'package main\nimport "fmt"\nfunc main() {\n  ch := make(chan int)\n  fmt.Println(ch)\n}',
        null,
        'cpp',
      ),
    ).toBe('go');
  });

  it('falls back to notebook default language when hint is absent and snippet is empty or ambiguous', () => {
    expect(detectCodeLanguage('', null, 'rust')).toBe('rust');
    expect(detectCodeLanguage('   ', null, 'python')).toBe('python');
    expect(detectCodeLanguage('foo', 'unknown-mode', 'go')).toBe('go');
    expect(detectCodeLanguage('', null, 'unknown-default')).toBe('cpp');
  });
});
