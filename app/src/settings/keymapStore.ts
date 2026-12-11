import defaultKeymapJson from '../app/keymap.default.json';
import { getSettings, setSetting } from '../ipc/client';

export const KEYMAP_SETTING_KEY = 'keymap';

const DEFAULTS: Readonly<Record<string, string>> = defaultKeymapJson;
const RESERVED_QUIT_CHORD = 'ctrl+q';

let overrides: Record<string, string> = {};
let effective: Readonly<Record<string, string>> = { ...DEFAULTS };
const listeners = new Set<() => void>();
let keyCaptureActive = false;
const SUSPENDED_KEYMAP: Readonly<Record<string, string>> = {};

function rebuild(): void {
  effective = { ...DEFAULTS, ...overrides };
  for (const listener of listeners) {
    listener();
  }
}

function normalize(chord: string): string {
  return chord.trim().toLowerCase();
}

function persist(): Promise<void> {
  return setSetting(KEYMAP_SETTING_KEY, JSON.stringify(overrides));
}

function parseOverrides(raw: string | undefined): Record<string, string> {
  if (!raw) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== 'object' || parsed === null) {
      return {};
    }
    const next: Record<string, string> = {};
    for (const [id, chord] of Object.entries(parsed)) {
      if (id in DEFAULTS && typeof chord === 'string') {
        next[id] = chord;
      }
    }
    return next;
  } catch {
    return {};
  }
}

export function getDefaultKeymap(): Readonly<Record<string, string>> {
  return DEFAULTS;
}

export function getEffectiveKeymap(): Readonly<Record<string, string>> {
  return effective;
}

export function setKeyCaptureActive(active: boolean): void {
  keyCaptureActive = active;
}

export function getRouterKeymap(): Readonly<Record<string, string>> {
  return keyCaptureActive ? SUSPENDED_KEYMAP : effective;
}

export function getEffectiveShortcut(commandId: string): string {
  return effective[commandId] ?? '';
}

export function isCustomized(commandId: string): boolean {
  return commandId in overrides;
}

export function hasAnyOverride(): boolean {
  return Object.keys(overrides).length > 0;
}

export function subscribeKeymap(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function loadKeymap(): Promise<void> {
  try {
    const raw = await getSettings();
    overrides = parseOverrides(raw[KEYMAP_SETTING_KEY]);
  } catch {
    overrides = {};
  }
  rebuild();
}

export function resetKeymapState(): void {
  overrides = {};
  rebuild();
}

export function findConflict(commandId: string, chord: string): string | null {
  const target = normalize(chord);
  if (target.length === 0) {
    return null;
  }
  for (const [id, bound] of Object.entries(effective)) {
    if (id !== commandId && normalize(bound) === target) {
      return id;
    }
  }
  return null;
}

export function isReservedChord(chord: string): boolean {
  return normalize(chord) === RESERVED_QUIT_CHORD;
}

export class KeymapConflictError extends Error {
  readonly conflictId: string;

  constructor(conflictId: string) {
    super(`Chord already bound to ${conflictId}`);
    this.name = 'KeymapConflictError';
    this.conflictId = conflictId;
  }
}

function setOverride(commandId: string, chord: string): void {
  if (normalize(DEFAULTS[commandId] ?? '') === normalize(chord)) {
    delete overrides[commandId];
  } else {
    overrides[commandId] = chord;
  }
}

export async function rebindCommand(
  commandId: string,
  chord: string,
  confirmUnbindConflict = false,
): Promise<void> {
  if (!(commandId in DEFAULTS)) {
    return;
  }
  const conflictId = findConflict(commandId, chord);
  if (conflictId !== null) {
    if (!confirmUnbindConflict) {
      throw new KeymapConflictError(conflictId);
    }
    overrides[conflictId] = '';
  }
  setOverride(commandId, chord);
  rebuild();
  await persist();
}

export async function resetCommandBinding(commandId: string): Promise<void> {
  delete overrides[commandId];
  rebuild();
  await persist();
}

export async function resetAllBindings(): Promise<void> {
  overrides = {};
  rebuild();
  await persist();
}

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta']);

const KEY_LABEL_MAP: Readonly<Record<string, string>> = {
  arrowleft: '←',
  arrowright: '→',
  arrowup: '↑',
  arrowdown: '↓',
  escape: 'Esc',
  backspace: '⌫',
  delete: 'Del',
  enter: '↵',
};

function formatShortcutToken(token: string): string {
  return KEY_LABEL_MAP[token.toLowerCase()] ?? token;
}

export function formatShortcutLabel(chord: string): string {
  const trimmed = chord.trim();
  if (trimmed.length === 0) {
    return '';
  }
  return trimmed
    .split(/\s+/)
    .map((step) => step.split('+').map(formatShortcutToken).join('+'))
    .join(' ');
}

export function chordFromEvent(event: KeyboardEvent): string | null {
  if (MODIFIER_KEYS.has(event.key) || event.key === ' ') {
    return null;
  }
  const parts: string[] = [];
  if (event.ctrlKey || event.metaKey) {
    parts.push('Ctrl');
  }
  if (event.altKey) {
    parts.push('Alt');
  }
  if (event.shiftKey) {
    parts.push('Shift');
  }
  const key = event.key === '+' ? '=' : event.key;
  parts.push(key.length === 1 ? key.toUpperCase() : key);
  return parts.join('+');
}
