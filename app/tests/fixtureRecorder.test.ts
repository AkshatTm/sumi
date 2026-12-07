import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import {
  buildFixturePayload,
  FixtureRecorder,
} from '../src/dev/FixtureRecorder';
import { useModeStore } from '../src/stores/modeStore';
import { createSyntheticPointerEvent } from './helpers/pointerEvents';

describe('FixtureRecorder', () => {
  beforeEach(() => {
    useModeStore.getState().reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds valid SYSTEM_DESIGN §13 fixture JSON payload', () => {
    const payload = buildFixturePayload(
      'line-07',
      'pivot goes to its final index',
      'Body',
      [
        [
          [412.54, 880.02, 0],
          [413.14, 878.41, 4.24],
        ],
        [[430.01, 872.34, 310.84]],
      ],
    );

    expect(payload).toEqual({
      id: 'line-07',
      text: 'pivot goes to its final index',
      level: 'Body',
      strokes: [
        [
          [412.5, 880, 0],
          [413.1, 878.4, 4.2],
        ],
        [[430, 872.3, 310.8]],
      ],
    });

    const parsed = JSON.parse(JSON.stringify(payload));
    expect(typeof parsed.id).toBe('string');
    expect(typeof parsed.text).toBe('string');
    expect(['Small', 'Body', 'SubHeading', 'Heading']).toContain(parsed.level);
    expect(Array.isArray(parsed.strokes)).toBe(true);
    expect(parsed.strokes[0][0]).toHaveLength(3);
  });

  it('defaults blank id to line-01', () => {
    const payload = buildFixturePayload('   ', 'quicksort', 'Heading', []);
    expect(payload.id).toBe('line-01');
    expect(payload.level).toBe('Heading');
    expect(payload.strokes).toEqual([]);
  });

  it('renders FixtureRecorder with valid JSON preview in standalone Vitest', async () => {
    await act(async () => {
      render(createElement(FixtureRecorder));
    });
    const preview = screen.getByTestId('fixture-json-preview');
    const parsed = JSON.parse(preview.textContent ?? '{}');
    expect(parsed).toEqual({
      id: 'line-01',
      text: '',
      level: 'Body',
      strokes: [],
    });
  });

  it('captures pen strokes, supports undo/clear, and saves valid JSON via fallback', async () => {
    const createObjectUrlSpy = vi.fn(() => 'blob:mock-fixture');
    const revokeObjectUrlSpy = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      value: createObjectUrlSpy,
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: revokeObjectUrlSpy,
      configurable: true,
    });

    await act(async () => {
      render(createElement(App));
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('dev-p0-spike-toggle'));
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Fixture Recorder' }));
    });

    fireEvent.change(screen.getByTestId('fixture-id-input'), {
      target: { value: 'line-09' },
    });
    fireEvent.change(screen.getByTestId('fixture-text-input'), {
      target: { value: 'binary search' },
    });
    fireEvent.change(screen.getByTestId('fixture-level-select'), {
      target: { value: 'SubHeading' },
    });

    const canvas = screen.getByTestId('fixture-canvas');
    act(() => {
      canvas.dispatchEvent(
        createSyntheticPointerEvent('pointerdown', {
          pointerType: 'pen',
          buttons: 1,
          pressure: 0.5,
          clientX: 100,
          clientY: 80,
        }),
      );
      canvas.dispatchEvent(
        createSyntheticPointerEvent('pointermove', {
          pointerType: 'pen',
          buttons: 1,
          pressure: 0.6,
          clientX: 140,
          clientY: 85,
        }),
      );
      canvas.dispatchEvent(
        createSyntheticPointerEvent('pointerup', {
          pointerType: 'pen',
          buttons: 0,
          clientX: 140,
          clientY: 85,
        }),
      );
    });

    const previewAfterStroke = JSON.parse(
      screen.getByTestId('fixture-json-preview').textContent ?? '{}',
    );
    expect(previewAfterStroke.id).toBe('line-09');
    expect(previewAfterStroke.text).toBe('binary search');
    expect(previewAfterStroke.level).toBe('SubHeading');
    expect(previewAfterStroke.strokes).toHaveLength(1);
    expect(previewAfterStroke.strokes[0].length).toBeGreaterThanOrEqual(2);
    expect(previewAfterStroke.strokes[0][0][2]).toBe(0);

    fireEvent.click(screen.getByTestId('fixture-save-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('fixture-save-status').textContent).toContain(
        'line-09.json',
      );
    });
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('fixture-undo-btn'));
    const previewAfterUndo = JSON.parse(
      screen.getByTestId('fixture-json-preview').textContent ?? '{}',
    );
    expect(previewAfterUndo.strokes).toEqual([]);
  });
});
