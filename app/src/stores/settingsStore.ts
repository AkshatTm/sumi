import { create } from 'zustand';
import { getSettings, setSetting } from '../ipc/client';
import type { CalibrationData, SizeLevelName } from '../ipc/types';

export type StrokeWidthsTuple = [number, number, number, number];

export const DEFAULT_CALIBRATION: CalibrationData = {
  xHeight: 28,
  slantDeg: 0,
  wordGap: 16.8,
  samples: 0,
};

export const DEFAULT_PAUSE_COMMIT_MS = 900;

export const DEFAULT_STROKE_WIDTHS: StrokeWidthsTuple = [1.8, 2.2, 2.8, 3.4];

export const SIZE_LEVEL_FACTORS: readonly [number, number, number, number] = [
  0.35, 0.45, 0.75, 1.15,
];

export const SIZE_LEVEL_NAMES: readonly SizeLevelName[] = [
  'Small',
  'Body',
  'SubHeading',
  'Heading',
];

export const SIZE_LEVEL_LABELS: readonly string[] = [
  'Small',
  'Body',
  'Sub-heading',
  'Heading',
];

export interface SettingsState {
  calibration: CalibrationData;
  pauseCommitMs: number;
  strokeWidths: StrokeWidthsTuple;
  calibrationModalOpen: boolean;
  calibrationBannerDismissed: boolean;
  loaded: boolean;
  loadSettings: () => Promise<void>;
  updateCalibration: (calibration: CalibrationData) => Promise<void>;
  setPauseCommitMs: (ms: number) => Promise<void>;
  setStrokeWidths: (widths: StrokeWidthsTuple) => Promise<void>;
  setCalibrationModalOpen: (open: boolean) => void;
  dismissCalibrationBanner: () => Promise<void>;
  reset: () => void;
}

function parseCalibration(raw: string | undefined): CalibrationData {
  if (!raw) {
    return { ...DEFAULT_CALIBRATION };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<CalibrationData>;
    const xHeight =
      typeof parsed.xHeight === 'number' && Number.isFinite(parsed.xHeight)
        ? Math.max(8, Math.min(160, parsed.xHeight))
        : DEFAULT_CALIBRATION.xHeight;
    const slantDeg =
      typeof parsed.slantDeg === 'number' && Number.isFinite(parsed.slantDeg)
        ? Math.max(-15, Math.min(15, parsed.slantDeg))
        : DEFAULT_CALIBRATION.slantDeg;
    const wordGap =
      typeof parsed.wordGap === 'number' && Number.isFinite(parsed.wordGap)
        ? Math.max(4, Math.min(120, parsed.wordGap))
        : DEFAULT_CALIBRATION.wordGap;
    const samples =
      typeof parsed.samples === 'number' &&
      Number.isFinite(parsed.samples) &&
      parsed.samples >= 0
        ? Math.floor(parsed.samples)
        : DEFAULT_CALIBRATION.samples;
    return { xHeight, slantDeg, wordGap, samples };
  } catch {
    return { ...DEFAULT_CALIBRATION };
  }
}

function parsePauseCommitMs(raw: string | undefined): number {
  if (!raw) {
    return DEFAULT_PAUSE_COMMIT_MS;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_PAUSE_COMMIT_MS;
  }
  return Math.max(150, Math.min(5000, Math.round(parsed)));
}

function parseStrokeWidths(raw: string | undefined): StrokeWidthsTuple {
  if (!raw) {
    return [...DEFAULT_STROKE_WIDTHS];
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length !== 4) {
      return [...DEFAULT_STROKE_WIDTHS];
    }
    const next: StrokeWidthsTuple = [
      Number(parsed[0]),
      Number(parsed[1]),
      Number(parsed[2]),
      Number(parsed[3]),
    ];
    for (let i = 0; i < 4; i += 1) {
      const val = next[i];
      if (val === undefined || !Number.isFinite(val) || val <= 0) {
        return [...DEFAULT_STROKE_WIDTHS];
      }
    }
    return next;
  } catch {
    return [...DEFAULT_STROKE_WIDTHS];
  }
}

export const useSettingsStore = create<SettingsState>((set) => ({
  calibration: { ...DEFAULT_CALIBRATION },
  pauseCommitMs: DEFAULT_PAUSE_COMMIT_MS,
  strokeWidths: [...DEFAULT_STROKE_WIDTHS],
  calibrationModalOpen: false,
  calibrationBannerDismissed: false,
  loaded: false,

  loadSettings: async () => {
    try {
      const raw = await getSettings();
      set({
        calibration: parseCalibration(raw.calibration),
        pauseCommitMs: parsePauseCommitMs(raw.pauseCommitMs),
        strokeWidths: parseStrokeWidths(raw.strokeWidths),
        calibrationBannerDismissed: raw.calibrationBannerDismissed === 'true',
        loaded: true,
      });
    } catch {
      set({ loaded: true });
    }
  },

  updateCalibration: async (calibration) => {
    set({ calibration });
    await setSetting('calibration', JSON.stringify(calibration));
  },

  setPauseCommitMs: async (ms) => {
    const clamped = Math.max(150, Math.min(5000, Math.round(ms)));
    set({ pauseCommitMs: clamped });
    await setSetting('pauseCommitMs', String(clamped));
  },

  setStrokeWidths: async (widths) => {
    const copy: StrokeWidthsTuple = [...widths];
    set({ strokeWidths: copy });
    await setSetting('strokeWidths', JSON.stringify(copy));
  },

  setCalibrationModalOpen: (calibrationModalOpen) =>
    set({ calibrationModalOpen }),

  dismissCalibrationBanner: async () => {
    set({ calibrationBannerDismissed: true });
    await setSetting('calibrationBannerDismissed', 'true');
  },

  reset: () =>
    set({
      calibration: { ...DEFAULT_CALIBRATION },
      pauseCommitMs: DEFAULT_PAUSE_COMMIT_MS,
      strokeWidths: [...DEFAULT_STROKE_WIDTHS],
      calibrationModalOpen: false,
      calibrationBannerDismissed: false,
      loaded: false,
    }),
}));
