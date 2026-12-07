import { describe, expect, it, vi } from 'vitest';
import { InputRouter } from '../src/input/inputRouter';
import { PerfTracker } from '../src/perf/perfTracker';
import { useModeStore } from '../src/stores/modeStore';

describe('PerfTracker', () => {
  it('returns zeroes when empty', () => {
    const tracker = new PerfTracker(64);
    expect(tracker.getSnapshot()).toEqual({
      fps: 0,
      frameP50Ms: 0,
      frameP95Ms: 0,
      penLatencyP50Ms: 0,
      penLatencyP95Ms: 0,
      commitP50Ms: 0,
      commitP95Ms: 0,
      frameSampleCount: 0,
      penSampleCount: 0,
      commitSampleCount: 0,
    });
  });

  it('computes FPS, p50, and p95 accurately', () => {
    const tracker = new PerfTracker(128);

    let time = 1000;
    tracker.recordFrame(time);
    for (let i = 1; i <= 100; i++) {
      time += i <= 95 ? 16 : 32;
      tracker.recordFrame(time);
    }

    for (let i = 1; i <= 100; i++) {
      tracker.recordPenLatency(i);
      tracker.recordCommitDuration(i * 0.25);
    }

    const snap = tracker.getSnapshot();
    expect(snap.frameSampleCount).toBe(100);
    expect(snap.penSampleCount).toBe(100);
    expect(snap.commitSampleCount).toBe(100);
    expect(snap.frameP50Ms).toBe(16);
    expect(snap.frameP95Ms).toBe(16);
    expect(snap.penLatencyP50Ms).toBe(50);
    expect(snap.penLatencyP95Ms).toBe(95);
    expect(snap.commitP50Ms).toBe(12.5);
    expect(snap.commitP95Ms).toBe(23.75);
    expect(snap.fps).toBeCloseTo(1000 / 16.8, 1);
  });

  it('overwrites old samples cleanly when ring buffer wraps around', () => {
    const tracker = new PerfTracker(8);

    for (let i = 0; i < 16; i++) {
      tracker.recordPenLatency(i < 8 ? 100 : 10);
    }

    const snap = tracker.getSnapshot();
    expect(snap.penSampleCount).toBe(8);
    expect(snap.penLatencyP50Ms).toBe(10);
    expect(snap.penLatencyP95Ms).toBe(10);
  });

  it('toggles perf overlay via Ctrl+Shift+F12 through InputRouter', () => {
    useModeStore.getState().reset();
    const toggleSpy = vi.spyOn(useModeStore.getState(), 'togglePerfOverlay');

    const router = new InputRouter({
      getMode: () => useModeStore.getState().mode,
      onTogglePerfOverlay: () => useModeStore.getState().togglePerfOverlay(),
    });
    router.attach();

    expect(useModeStore.getState().perfOverlayOpen).toBe(false);

    const keyDown = new KeyboardEvent('keydown', {
      key: 'F12',
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(keyDown);

    expect(keyDown.defaultPrevented).toBe(true);
    expect(toggleSpy).toHaveBeenCalledTimes(1);
    expect(useModeStore.getState().perfOverlayOpen).toBe(true);

    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'F12',
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(useModeStore.getState().perfOverlayOpen).toBe(false);

    router.detach();
    toggleSpy.mockRestore();
  });
});
