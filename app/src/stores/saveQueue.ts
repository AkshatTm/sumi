import { savePage } from '../ipc/client';
import type {
  InkWordRecord,
  SavePagePayload,
  SketchRecord,
} from '../ipc/types';

export type SaveStatus = 'saved' | 'saving' | 'error';

export type SavePayloadWithoutBaseRev = Omit<SavePagePayload, 'baseRev'>;

export interface SaveQueueOptions {
  debounceMs?: number | undefined;
  saveFn?: ((payload: SavePagePayload) => Promise<number>) | undefined;
  onStatusChange?:
    | ((status: SaveStatus, error: string | null) => void)
    | undefined;
  onSaved?: ((pageId: string, newRev: number) => void) | undefined;
}

interface PendingDelta {
  id: string;
  title?: string | undefined;
  docJson: string;
  inkUpserts: Map<string, InkWordRecord>;
  inkDeletes: Set<string>;
  sketchUpserts: Map<string, SketchRecord>;
  sketchDeletes: Set<string>;
  headings: SavePagePayload['headings'];
}

function mergePendingDelta(
  existing: PendingDelta | null,
  incoming: SavePayloadWithoutBaseRev,
): PendingDelta {
  const next: PendingDelta = existing
    ? {
        id: incoming.id,
        title: incoming.title !== undefined ? incoming.title : existing.title,
        docJson: incoming.docJson,
        inkUpserts: new Map(existing.inkUpserts),
        inkDeletes: new Set(existing.inkDeletes),
        sketchUpserts: new Map(existing.sketchUpserts),
        sketchDeletes: new Set(existing.sketchDeletes),
        headings: [...incoming.headings],
      }
    : {
        id: incoming.id,
        title: incoming.title,
        docJson: incoming.docJson,
        inkUpserts: new Map(),
        inkDeletes: new Set(),
        sketchUpserts: new Map(),
        sketchDeletes: new Set(),
        headings: [...incoming.headings],
      };

  for (const id of incoming.inkDeletes) {
    next.inkUpserts.delete(id);
    next.inkDeletes.add(id);
  }
  for (const word of incoming.inkUpserts) {
    next.inkDeletes.delete(word.id);
    next.inkUpserts.set(word.id, word);
  }

  for (const id of incoming.sketchDeletes) {
    next.sketchUpserts.delete(id);
    next.sketchDeletes.add(id);
  }
  for (const sketch of incoming.sketchUpserts) {
    next.sketchDeletes.delete(sketch.id);
    next.sketchUpserts.set(sketch.id, sketch);
  }

  return next;
}

function buildPayload(delta: PendingDelta, baseRev: number): SavePagePayload {
  return {
    id: delta.id,
    baseRev,
    ...(delta.title !== undefined ? { title: delta.title } : {}),
    docJson: delta.docJson,
    inkUpserts: [...delta.inkUpserts.values()],
    inkDeletes: [...delta.inkDeletes.values()],
    sketchUpserts: [...delta.sketchUpserts.values()],
    sketchDeletes: [...delta.sketchDeletes.values()],
    headings: delta.headings,
  };
}

export class SaveQueue {
  private readonly debounceMs: number;
  private readonly saveFn: (payload: SavePagePayload) => Promise<number>;
  private readonly onStatusChange:
    | ((status: SaveStatus, error: string | null) => void)
    | undefined;
  private readonly onSaved:
    | ((pageId: string, newRev: number) => void)
    | undefined;

  private pageId = '';
  private rev = 0;
  private generation = 0;
  private status: SaveStatus = 'saved';
  private lastError: string | null = null;
  private pending: PendingDelta | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private activeDrainPromise: Promise<void> | null = null;
  private destroyed = false;

  constructor(options: SaveQueueOptions = {}) {
    this.debounceMs = options.debounceMs ?? 300;
    this.saveFn = options.saveFn ?? savePage;
    this.onStatusChange = options.onStatusChange;
    this.onSaved = options.onSaved;
  }

  getState(): {
    pageId: string;
    rev: number;
    status: SaveStatus;
    error: string | null;
    hasPending: boolean;
    inFlight: boolean;
  } {
    return {
      pageId: this.pageId,
      rev: this.rev,
      status: this.status,
      error: this.lastError,
      hasPending: this.pending !== null,
      inFlight: this.activeDrainPromise !== null,
    };
  }

  reset(pageId: string, rev: number): void {
    this.clearTimer();
    this.generation += 1;
    this.pageId = pageId;
    this.rev = rev;
    this.pending = null;
    this.activeDrainPromise = null;
    this.setStatus('saved', null);
  }

  enqueue(payload: SavePayloadWithoutBaseRev): void {
    if (this.destroyed || payload.id.length === 0) {
      return;
    }
    if (this.pageId.length > 0 && payload.id !== this.pageId) {
      return;
    }
    if (this.pageId.length === 0) {
      this.pageId = payload.id;
    }

    this.pending = mergePendingDelta(this.pending, payload);
    this.setStatus('saving', null);

    if (this.activeDrainPromise === null) {
      this.scheduleDebounce();
    }
  }

  async flush(): Promise<void> {
    if (this.destroyed) {
      return;
    }
    this.clearTimer();
    if (this.activeDrainPromise === null && this.pending === null) {
      return;
    }
    if (this.activeDrainPromise !== null) {
      await this.activeDrainPromise;
      if (this.pending === null) {
        return;
      }
    }
    await this.drain();
  }

  destroy(): void {
    this.destroyed = true;
    this.clearTimer();
    this.generation += 1;
    this.pending = null;
    this.activeDrainPromise = null;
  }

  private scheduleDebounce(): void {
    this.clearTimer();
    const capturedGeneration = this.generation;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.destroyed || this.generation !== capturedGeneration) {
        return;
      }
      void this.drain().catch(() => undefined);
    }, this.debounceMs);
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private setStatus(status: SaveStatus, error: string | null): void {
    if (this.status === status && this.lastError === error) {
      return;
    }
    this.status = status;
    this.lastError = error;
    this.onStatusChange?.(status, error);
  }

  private drain(): Promise<void> {
    if (this.activeDrainPromise !== null) {
      return this.activeDrainPromise;
    }
    if (this.pending === null) {
      return Promise.resolve();
    }

    const capturedGeneration = this.generation;
    const promise = (async () => {
      while (
        !this.destroyed &&
        this.generation === capturedGeneration &&
        this.pending !== null
      ) {
        const batch = this.pending;
        this.pending = null;
        this.setStatus('saving', null);

        const fullPayload = buildPayload(batch, this.rev);
        try {
          const newRev = await this.saveFn(fullPayload);
          if (this.destroyed || this.generation !== capturedGeneration) {
            return;
          }
          if (newRev <= this.rev) {
            throw new Error(
              `Non-monotonic revision returned for ${batch.id}: expected > ${this.rev}, got ${newRev}`,
            );
          }
          this.rev = newRev;
          this.onSaved?.(batch.id, newRev);
        } catch (error) {
          if (this.destroyed || this.generation !== capturedGeneration) {
            return;
          }
          const message =
            error instanceof Error ? error.message : 'Failed to save page';
          this.pending = this.pending
            ? mergePendingDelta(batch, buildPayload(this.pending, this.rev))
            : batch;
          this.setStatus('error', message);
          throw error;
        }
      }

      if (!this.destroyed && this.generation === capturedGeneration) {
        this.setStatus('saved', null);
      }
    })();

    this.activeDrainPromise = promise;
    return promise.finally(() => {
      if (this.activeDrainPromise === promise) {
        this.activeDrainPromise = null;
      }
    });
  }
}
