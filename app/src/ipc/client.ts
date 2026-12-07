import { invoke } from '@tauri-apps/api/core';
import type { FixtureLine, RuntimeInfo } from './types';

export interface SaveFixtureResult {
  via: 'tauri' | 'download';
  location: string;
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function getRuntimeInfo(): Promise<RuntimeInfo> {
  if (isTauriRuntime()) {
    return invoke<RuntimeInfo>('get_runtime_info');
  }
  return {
    appName: 'Sumi',
    version: '0.1.0',
    debug: Boolean(import.meta.env?.DEV),
  };
}

function triggerFixtureDownload(fixture: FixtureLine): string {
  const safeId =
    fixture.id.trim().length > 0 ? fixture.id.trim() : 'fixture-line';
  const filename = `${safeId}.json`;
  if (
    typeof document !== 'undefined' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  ) {
    const payload = `${JSON.stringify(fixture, null, 2)}\n`;
    const blob = new Blob([payload], { type: 'application/json' });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);
  }
  return filename;
}

export async function saveFixtureLine(
  fixture: FixtureLine,
): Promise<SaveFixtureResult> {
  if (isTauriRuntime()) {
    const location = await invoke<string>('save_fixture_line', { fixture });
    return { via: 'tauri', location };
  }
  const location = triggerFixtureDownload(fixture);
  return { via: 'download', location };
}
