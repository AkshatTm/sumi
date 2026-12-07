export interface PerfSnapshot {
  fps: number;
  frameP50Ms: number;
  frameP95Ms: number;
  penLatencyP50Ms: number;
  penLatencyP95Ms: number;
  commitP50Ms: number;
  commitP95Ms: number;
  frameSampleCount: number;
  penSampleCount: number;
  commitSampleCount: number;
}

class Float64Ring {
  readonly data: Float64Array;
  readonly capacity: number;
  head = 0;
  count = 0;

  constructor(capacity: number) {
    this.capacity = Math.max(1, capacity);
    this.data = new Float64Array(this.capacity);
  }

  push(value: number): void {
    this.data[this.head] = value;
    this.head = (this.head + 1) % this.capacity;
    if (this.count < this.capacity) {
      this.count += 1;
    }
  }

  reset(): void {
    this.head = 0;
    this.count = 0;
    this.data.fill(0);
  }

  mean(): number {
    if (this.count === 0) {
      return 0;
    }
    let total = 0;
    for (let i = 0; i < this.count; i++) {
      total += this.data[i] ?? 0;
    }
    return total / this.count;
  }

  percentile(p: number, scratch: Float64Array): number {
    if (this.count === 0) {
      return 0;
    }
    const len = this.count;
    for (let i = 0; i < len; i++) {
      scratch[i] = this.data[i] ?? 0;
    }
    const view = scratch.subarray(0, len);
    view.sort();
    const index = Math.min(
      len - 1,
      Math.max(0, Math.ceil((p / 100) * len) - 1),
    );
    return view[index] ?? 0;
  }
}

export class PerfTracker {
  private readonly frameIntervals: Float64Ring;
  private readonly penLatencies: Float64Ring;
  private readonly commitDurations: Float64Ring;
  private readonly scratch: Float64Array;
  private lastFrameTimestampMs: number | null = null;

  constructor(capacity = 256) {
    const safeCapacity = Math.max(1, capacity);
    this.frameIntervals = new Float64Ring(safeCapacity);
    this.penLatencies = new Float64Ring(safeCapacity);
    this.commitDurations = new Float64Ring(safeCapacity);
    this.scratch = new Float64Array(safeCapacity);
  }

  recordFrame(timestampMs: number): void {
    if (this.lastFrameTimestampMs !== null) {
      const dt = timestampMs - this.lastFrameTimestampMs;
      if (dt > 0 && dt < 2000) {
        this.frameIntervals.push(dt);
      }
    }
    this.lastFrameTimestampMs = timestampMs;
  }

  recordPenLatency(latencyMs: number): void {
    if (!Number.isFinite(latencyMs)) {
      return;
    }
    this.penLatencies.push(Math.max(0, latencyMs));
  }

  recordCommitDuration(durationMs: number): void {
    if (!Number.isFinite(durationMs)) {
      return;
    }
    this.commitDurations.push(Math.max(0, durationMs));
  }

  reset(): void {
    this.lastFrameTimestampMs = null;
    this.frameIntervals.reset();
    this.penLatencies.reset();
    this.commitDurations.reset();
  }

  getSnapshot(): PerfSnapshot {
    const meanFrameMs = this.frameIntervals.mean();
    const fps = meanFrameMs > 0 ? 1000 / meanFrameMs : 0;

    return {
      fps,
      frameP50Ms: this.frameIntervals.percentile(50, this.scratch),
      frameP95Ms: this.frameIntervals.percentile(95, this.scratch),
      penLatencyP50Ms: this.penLatencies.percentile(50, this.scratch),
      penLatencyP95Ms: this.penLatencies.percentile(95, this.scratch),
      commitP50Ms: this.commitDurations.percentile(50, this.scratch),
      commitP95Ms: this.commitDurations.percentile(95, this.scratch),
      frameSampleCount: this.frameIntervals.count,
      penSampleCount: this.penLatencies.count,
      commitSampleCount: this.commitDurations.count,
    };
  }
}

export const perfTracker = new PerfTracker(256);
