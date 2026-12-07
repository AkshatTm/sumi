import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InkWordRecord, SavePagePayload } from '../src/ipc/types';
import { SaveQueue, type SaveStatus } from '../src/stores/saveQueue';

function makeWord(id: string): InkWordRecord {
  return {
    id,
    pageId: 'page-1',
    sizeLevel: 1,
    color: 0,
    width: 40,
    height: 14,
    baseline: 11,
    strokes: [1, 2, 3],
    rawStrokes: [1, 2, 3],
    recognizedText: null,
  };
}

describe('SaveQueue', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('debounces rapid edits for 300 ms and sends one coalesced save with monotonic baseRev', async () => {
    const sent: SavePagePayload[] = [];
    const statuses: SaveStatus[] = [];
    const saveFn = vi.fn(async (payload: SavePagePayload) => {
      sent.push(payload);
      return payload.baseRev + 1;
    });

    const queue = new SaveQueue({
      debounceMs: 300,
      saveFn,
      onStatusChange: (status) => {
        statuses.push(status);
      },
    });
    queue.reset('page-1', 2);

    queue.enqueue({
      id: 'page-1',
      title: 'First Title',
      docJson: '{"doc":1}',
      inkUpserts: [makeWord('w1'), makeWord('w2')],
      inkDeletes: [],
      sketchUpserts: [],
      sketchDeletes: [],
      headings: [],
    });

    await vi.advanceTimersByTimeAsync(200);
    expect(saveFn).not.toHaveBeenCalled();

    queue.enqueue({
      id: 'page-1',
      docJson: '{"doc":2}',
      inkUpserts: [makeWord('w3')],
      inkDeletes: ['w1'],
      sketchUpserts: [],
      sketchDeletes: [],
      headings: [],
    });

    await vi.advanceTimersByTimeAsync(200);
    expect(saveFn).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(100);
    expect(saveFn).toHaveBeenCalledTimes(1);
    expect(sent[0]).toEqual({
      id: 'page-1',
      baseRev: 2,
      title: 'First Title',
      docJson: '{"doc":2}',
      inkUpserts: [makeWord('w2'), makeWord('w3')],
      inkDeletes: ['w1'],
      sketchUpserts: [],
      sketchDeletes: [],
      headings: [],
    });
    expect(queue.getState().rev).toBe(3);
    expect(queue.getState().status).toBe('saved');
    expect(statuses).toEqual(['saving', 'saved']);

    queue.destroy();
  });

  it('serializes saves and coalesces edits arriving while a save is in-flight', async () => {
    const sent: SavePagePayload[] = [];
    const deferred: { resolve: ((rev: number) => void) | null } = {
      resolve: null,
    };
    let callCount = 0;

    const saveFn = vi.fn((payload: SavePagePayload) => {
      sent.push(payload);
      callCount += 1;
      if (callCount === 1) {
        return new Promise<number>((resolve) => {
          deferred.resolve = resolve;
        });
      }
      return Promise.resolve(payload.baseRev + 1);
    });

    const queue = new SaveQueue({ debounceMs: 300, saveFn });
    queue.reset('page-1', 0);

    queue.enqueue({
      id: 'page-1',
      docJson: '{"step":1}',
      inkUpserts: [],
      inkDeletes: [],
      sketchUpserts: [],
      sketchDeletes: [],
      headings: [],
    });

    await vi.advanceTimersByTimeAsync(300);
    expect(saveFn).toHaveBeenCalledTimes(1);
    expect(queue.getState().inFlight).toBe(true);

    queue.enqueue({
      id: 'page-1',
      docJson: '{"step":2}',
      inkUpserts: [makeWord('w1')],
      inkDeletes: [],
      sketchUpserts: [],
      sketchDeletes: [],
      headings: [],
    });
    queue.enqueue({
      id: 'page-1',
      title: 'Updated',
      docJson: '{"step":3}',
      inkUpserts: [makeWord('w2')],
      inkDeletes: [],
      sketchUpserts: [],
      sketchDeletes: [],
      headings: [],
    });

    expect(saveFn).toHaveBeenCalledTimes(1);

    deferred.resolve?.(1);
    await vi.advanceTimersByTimeAsync(0);

    expect(saveFn).toHaveBeenCalledTimes(2);
    expect(sent[0]?.baseRev).toBe(0);
    expect(sent[1]?.baseRev).toBe(1);
    expect(sent[1]?.docJson).toBe('{"step":3}');
    expect(sent[1]?.title).toBe('Updated');
    expect(sent[1]?.inkUpserts.map((w) => w.id)).toEqual(['w1', 'w2']);
    expect(queue.getState().rev).toBe(2);
    expect(queue.getState().status).toBe('saved');

    queue.destroy();
  });

  it('flush cancels debounce and awaits completion before page switch', async () => {
    const saveFn = vi.fn(
      async (payload: SavePagePayload) => payload.baseRev + 1,
    );
    const queue = new SaveQueue({ debounceMs: 300, saveFn });
    queue.reset('page-1', 5);

    queue.enqueue({
      id: 'page-1',
      docJson: '{"flushed":true}',
      inkUpserts: [],
      inkDeletes: [],
      sketchUpserts: [],
      sketchDeletes: [],
      headings: [],
    });

    expect(saveFn).not.toHaveBeenCalled();
    await queue.flush();

    expect(saveFn).toHaveBeenCalledTimes(1);
    expect(saveFn).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'page-1',
        baseRev: 5,
        docJson: '{"flushed":true}',
      }),
    );
    expect(queue.getState().rev).toBe(6);
    expect(queue.getState().status).toBe('saved');

    queue.destroy();
  });

  it('surfaces stale revision errors cleanly and rejects flush', async () => {
    const statusEvents: Array<{ status: SaveStatus; error: string | null }> =
      [];
    const saveFn = vi.fn(async () => {
      throw new Error('Stale revision for page page-1: expected 4, got 2');
    });

    const queue = new SaveQueue({
      debounceMs: 300,
      saveFn,
      onStatusChange: (status, error) => {
        statusEvents.push({ status, error });
      },
    });
    queue.reset('page-1', 2);

    queue.enqueue({
      id: 'page-1',
      docJson: '{"broken":true}',
      inkUpserts: [],
      inkDeletes: [],
      sketchUpserts: [],
      sketchDeletes: [],
      headings: [],
    });

    await expect(queue.flush()).rejects.toThrow('Stale revision');
    expect(queue.getState().status).toBe('error');
    expect(queue.getState().error).toContain('Stale revision');
    expect(statusEvents.at(-1)).toEqual({
      status: 'error',
      error: 'Stale revision for page page-1: expected 4, got 2',
    });

    queue.destroy();
  });

  it('ignores stale in-flight resolution after reset to another page', async () => {
    const deferred: { resolve: ((rev: number) => void) | null } = {
      resolve: null,
    };
    const saveFn = vi.fn(
      () =>
        new Promise<number>((resolve) => {
          deferred.resolve = resolve;
        }),
    );

    const queue = new SaveQueue({ debounceMs: 300, saveFn });
    queue.reset('page-a', 1);
    queue.enqueue({
      id: 'page-a',
      docJson: '{"a":1}',
      inkUpserts: [],
      inkDeletes: [],
      sketchUpserts: [],
      sketchDeletes: [],
      headings: [],
    });

    await vi.advanceTimersByTimeAsync(300);
    queue.reset('page-b', 10);

    deferred.resolve?.(99);
    await vi.advanceTimersByTimeAsync(0);

    expect(queue.getState().pageId).toBe('page-b');
    expect(queue.getState().rev).toBe(10);
    expect(queue.getState().status).toBe('saved');

    queue.destroy();
  });
});
