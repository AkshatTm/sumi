import {
  perfTracker as defaultPerfTracker,
  type PerfTracker,
} from '../perf/perfTracker';
import type { GpuAdapterSummary } from '../stores/modeStore';

type WasmTessellateFn = (
  points: Float32Array,
  arg2: number | Uint32Array,
  arg3?: number,
) => Float32Array;

interface InkCoreWasmModule {
  default?: () => Promise<unknown>;
  tessellate_flat?: WasmTessellateFn;
}

interface CompletedStroke {
  points: Float32Array;
  floatStart: number;
  floatCount: number;
  width: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface InkRendererOptions {
  strokeWidth?: number | undefined;
  strokeColorRgba?: [number, number, number, number] | undefined;
  predictedColorRgba?: [number, number, number, number] | undefined;
  perfTracker?: PerfTracker | undefined;
  onGpuInfo?: ((info: GpuAdapterSummary) => void) | undefined;
}

const INITIAL_LIVE_FLOAT_CAPACITY = 16384;
const INITIAL_PREDICTED_FLOAT_CAPACITY = 2048;
const INITIAL_ACTIVE_POINT_CAPACITY = 4096;
const CAP_SEGMENTS = 8;
const DEFAULT_STROKE_WIDTH = 2.4;

const SHADER_STAGE_VERTEX =
  typeof GPUShaderStage !== 'undefined' ? GPUShaderStage.VERTEX : 0x1;
const SHADER_STAGE_FRAGMENT =
  typeof GPUShaderStage !== 'undefined' ? GPUShaderStage.FRAGMENT : 0x2;
const BUFFER_USAGE_COPY_DST =
  typeof GPUBufferUsage !== 'undefined' ? GPUBufferUsage.COPY_DST : 0x8;
const BUFFER_USAGE_VERTEX =
  typeof GPUBufferUsage !== 'undefined' ? GPUBufferUsage.VERTEX : 0x20;
const BUFFER_USAGE_UNIFORM =
  typeof GPUBufferUsage !== 'undefined' ? GPUBufferUsage.UNIFORM : 0x40;

const WGSL_STROKE_SHADER = `
struct Uniforms {
  viewport: vec2<f32>,
  pad: vec2<f32>,
  color: vec4<f32>,
};

@group(0) @binding(0) var<uniform> uniforms: Uniforms;

@vertex
fn vs_main(@location(0) pos: vec2<f32>) -> @builtin(position) vec4<f32> {
  let safe_w = max(uniforms.viewport.x, 1.0);
  let safe_h = max(uniforms.viewport.y, 1.0);
  let shifted_x = pos.x - uniforms.pad.x;
  let ndc_x = (shifted_x / safe_w) * 2.0 - 1.0;
  let ndc_y = 1.0 - (pos.y / safe_h) * 2.0;
  return vec4<f32>(ndc_x, ndc_y, 0.0, 1.0);
}

@fragment
fn fs_main() -> @location(0) vec4<f32> {
  return vec4<f32>(uniforms.color.rgb * uniforms.color.a, uniforms.color.a);
}
`;

const wasmGlob = import.meta.glob<InkCoreWasmModule>(
  '../wasm/ink-core/ink_core.js',
);

let cachedWasmPromise: Promise<WasmTessellateFn | null> | null = null;
let cachedTessellateFn: WasmTessellateFn | null = null;

async function loadInkCoreTessellate(): Promise<WasmTessellateFn | null> {
  if (cachedTessellateFn !== null) {
    return cachedTessellateFn;
  }
  if (cachedWasmPromise !== null) {
    return cachedWasmPromise;
  }
  const loader = wasmGlob['../wasm/ink-core/ink_core.js'];
  if (!loader) {
    return null;
  }
  cachedWasmPromise = loader()
    .then(async (mod) => {
      if (typeof mod.default === 'function') {
        await mod.default();
      }
      if (typeof mod.tessellate_flat === 'function') {
        cachedTessellateFn = mod.tessellate_flat;
        return cachedTessellateFn;
      }
      return null;
    })
    .catch(() => null);
  return cachedWasmPromise;
}

function nextPowerOfTwo(value: number): number {
  let n = 1;
  while (n < value) {
    n *= 2;
  }
  return n;
}

function detectNvidiaAdapter(info: GPUAdapterInfo | undefined): boolean {
  if (!info) {
    return false;
  }
  return (
    /nvidia/i.test(info.vendor) ||
    /nvidia/i.test(info.description) ||
    /nvidia/i.test(info.device) ||
    /nvidia/i.test(info.architecture)
  );
}

function distToSegmentSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0.00001) {
    const ox = px - ax;
    const oy = py - ay;
    return ox * ox + oy * oy;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  const rx = px - projX;
  const ry = py - projY;
  return rx * rx + ry * ry;
}

export class InkRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly perf: PerfTracker;
  private readonly onGpuInfo: ((info: GpuAdapterSummary) => void) | undefined;
  private liveColor: [number, number, number, number];
  private predictedColor: [number, number, number, number];

  private strokeWidth: number;
  private scrollOffsetX = 0;
  private cssWidth = 1;
  private cssHeight = 1;
  private dpr = 1;

  private liveFloatBuffer = new Float32Array(INITIAL_LIVE_FLOAT_CAPACITY);
  private liveFloatCount = 0;
  private dirtyFloatStart = 0;

  private predictedFloatBuffer = new Float32Array(
    INITIAL_PREDICTED_FLOAT_CAPACITY,
  );
  private predictedFloatCount = 0;

  private activeStrokePoints = new Float32Array(
    INITIAL_ACTIVE_POINT_CAPACITY * 3,
  );
  private activePointCount = 0;
  private activeStrokeFloatStart = 0;
  private activeMinX = Number.POSITIVE_INFINITY;
  private activeMinY = Number.POSITIVE_INFINITY;
  private activeMaxX = Number.NEGATIVE_INFINITY;
  private activeMaxY = Number.NEGATIVE_INFINITY;
  private hasActiveStroke = false;

  private readonly completedStrokes: CompletedStroke[] = [];
  private readonly singleOffsetArray = new Uint32Array([0]);

  private gpuDevice: GPUDevice | null = null;
  private gpuContext: GPUCanvasContext | null = null;
  private gpuPipeline: GPURenderPipeline | null = null;
  private liveGpuBuffer: GPUBuffer | null = null;
  private predictedGpuBuffer: GPUBuffer | null = null;
  private liveUniformBuffer: GPUBuffer | null = null;
  private predictedUniformBuffer: GPUBuffer | null = null;
  private liveBindGroup: GPUBindGroup | null = null;
  private predictedBindGroup: GPUBindGroup | null = null;
  private readonly uniformStaging = new Float32Array(8);
  private gpuLost = false;
  private liveGpuBufferNeedsRecreate = false;
  private predictedGpuBufferNeedsRecreate = false;

  private ctx2d: CanvasRenderingContext2D | null = null;
  private backend: 'webgpu' | 'canvas2d' | 'uninitialized' = 'uninitialized';

  private rafId: number | null = null;
  private destroyed = false;
  private needsRender = false;
  private pendingInputStartMs: number | null = null;
  private lassoRect: { x: number; y: number; w: number; h: number } | null =
    null;

  constructor(canvas: HTMLCanvasElement, options: InkRendererOptions = {}) {
    this.canvas = canvas;
    this.strokeWidth = options.strokeWidth ?? DEFAULT_STROKE_WIDTH;
    this.liveColor = options.strokeColorRgba ?? [0.902, 0.902, 0.89, 1];
    this.predictedColor = options.predictedColorRgba ?? [
      0.902, 0.902, 0.89, 0.55,
    ];
    this.perf = options.perfTracker ?? defaultPerfTracker;
    this.onGpuInfo = options.onGpuInfo;
  }

  async init(): Promise<GpuAdapterSummary> {
    this.resize();
    void loadInkCoreTessellate();

    if (
      typeof navigator === 'undefined' ||
      !('gpu' in navigator) ||
      !navigator.gpu
    ) {
      return this.initCanvas2DFallback(
        'WebGPU unavailable in this environment; using Canvas 2D fallback.',
      );
    }

    try {
      const adapter = await navigator.gpu.requestAdapter({
        powerPreference: 'high-performance',
      });
      if (!adapter) {
        return this.initCanvas2DFallback(
          'No WebGPU adapter found; using Canvas 2D fallback.',
        );
      }

      const info = adapter.info;
      const vendor = info?.vendor ?? '';
      const architecture = info?.architecture ?? '';
      const deviceName = info?.device ?? '';
      const description = info?.description ?? '';
      const isNvidia = detectNvidiaAdapter(info);

      const device = await adapter.requestDevice();
      const context = this.canvas.getContext('webgpu');
      if (!context) {
        return this.initCanvas2DFallback(
          'Could not acquire WebGPU canvas context; using Canvas 2D fallback.',
        );
      }

      const format = navigator.gpu.getPreferredCanvasFormat();
      context.configure({
        device,
        format,
        alphaMode: 'premultiplied',
      });

      this.setupWebGPUResources(device, context, format);

      void device.lost.then((lostInfo) => {
        if (this.destroyed) {
          return;
        }
        this.gpuLost = true;
        this.gpuDevice = null;
        this.gpuContext = null;
        const summary = this.initCanvas2DFallback(
          `WebGPU device lost (${lostInfo.message || 'unknown reason'}); switched to Canvas 2D.`,
        );
        this.onGpuInfo?.(summary);
      });

      this.backend = 'webgpu';
      const summary: GpuAdapterSummary = {
        backend: 'webgpu',
        vendor,
        architecture,
        device: deviceName,
        description,
        isNvidia,
        warningReason: isNvidia
          ? null
          : 'WebGPU adapter is not NVIDIA; verify Windows Graphics High-Performance setting.',
      };
      this.onGpuInfo?.(summary);
      this.startLoop();
      return summary;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'WebGPU initialization error';
      return this.initCanvas2DFallback(`${message}; using Canvas 2D fallback.`);
    }
  }

  private setupWebGPUResources(
    device: GPUDevice,
    context: GPUCanvasContext,
    format: GPUTextureFormat,
  ): void {
    const shaderModule = device.createShaderModule({
      code: WGSL_STROKE_SHADER,
    });

    const bindGroupLayout = device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: SHADER_STAGE_VERTEX | SHADER_STAGE_FRAGMENT,
          buffer: { type: 'uniform' },
        },
      ],
    });

    const pipelineLayout = device.createPipelineLayout({
      bindGroupLayouts: [bindGroupLayout],
    });

    const pipeline = device.createRenderPipeline({
      layout: pipelineLayout,
      vertex: {
        module: shaderModule,
        entryPoint: 'vs_main',
        buffers: [
          {
            arrayStride: 8,
            attributes: [
              {
                shaderLocation: 0,
                offset: 0,
                format: 'float32x2',
              },
            ],
          },
        ],
      },
      fragment: {
        module: shaderModule,
        entryPoint: 'fs_main',
        targets: [
          {
            format,
            blend: {
              color: {
                srcFactor: 'one',
                dstFactor: 'one-minus-src-alpha',
                operation: 'add',
              },
              alpha: {
                srcFactor: 'one',
                dstFactor: 'one-minus-src-alpha',
                operation: 'add',
              },
            },
          },
        ],
      },
      primitive: {
        topology: 'triangle-list',
      },
    });

    const liveGpuBuffer = device.createBuffer({
      size: this.liveFloatBuffer.byteLength,
      usage: BUFFER_USAGE_VERTEX | BUFFER_USAGE_COPY_DST,
    });

    const predictedGpuBuffer = device.createBuffer({
      size: this.predictedFloatBuffer.byteLength,
      usage: BUFFER_USAGE_VERTEX | BUFFER_USAGE_COPY_DST,
    });

    const liveUniformBuffer = device.createBuffer({
      size: 32,
      usage: BUFFER_USAGE_UNIFORM | BUFFER_USAGE_COPY_DST,
    });

    const predictedUniformBuffer = device.createBuffer({
      size: 32,
      usage: BUFFER_USAGE_UNIFORM | BUFFER_USAGE_COPY_DST,
    });

    const liveBindGroup = device.createBindGroup({
      layout: bindGroupLayout,
      entries: [
        {
          binding: 0,
          resource: { buffer: liveUniformBuffer },
        },
      ],
    });

    const predictedBindGroup = device.createBindGroup({
      layout: bindGroupLayout,
      entries: [
        {
          binding: 0,
          resource: { buffer: predictedUniformBuffer },
        },
      ],
    });

    this.gpuDevice = device;
    this.gpuContext = context;
    this.gpuPipeline = pipeline;
    this.liveGpuBuffer = liveGpuBuffer;
    this.predictedGpuBuffer = predictedGpuBuffer;
    this.liveUniformBuffer = liveUniformBuffer;
    this.predictedUniformBuffer = predictedUniformBuffer;
    this.liveBindGroup = liveBindGroup;
    this.predictedBindGroup = predictedBindGroup;
    this.gpuLost = false;
    this.liveGpuBufferNeedsRecreate = false;
    this.predictedGpuBufferNeedsRecreate = false;
    this.writeUniforms();
  }

  private initCanvas2DFallback(reason: string): GpuAdapterSummary {
    this.ctx2d = this.canvas.getContext('2d', { desynchronized: true });
    this.backend = 'canvas2d';
    const summary: GpuAdapterSummary = {
      backend: 'canvas2d',
      vendor: 'Canvas2D',
      architecture: '',
      device: 'Software / 2D Fallback',
      description: reason,
      isNvidia: false,
      warningReason: reason,
    };
    this.onGpuInfo?.(summary);
    this.needsRender = true;
    this.startLoop();
    return summary;
  }

  setStrokeWidth(width: number): void {
    this.strokeWidth = Math.max(0.5, width);
  }

  setScrollOffsetX(offsetX: number): void {
    const next = Number.isFinite(offsetX) ? Math.max(0, offsetX) : 0;
    if (next === this.scrollOffsetX) {
      return;
    }
    this.scrollOffsetX = next;
    if (this.backend === 'webgpu') {
      this.writeUniforms();
    }
    this.needsRender = true;
  }

  setStrokeColorRgba(rgba: readonly [number, number, number, number]): void {
    this.liveColor = [rgba[0], rgba[1], rgba[2], rgba[3]];
    this.predictedColor = [rgba[0], rgba[1], rgba[2], rgba[3] * 0.55];
    if (this.backend === 'webgpu') {
      this.writeUniforms();
    }
    this.needsRender = true;
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const width = rect.width > 0 ? rect.width : this.canvas.clientWidth || 640;
    const height =
      rect.height > 0 ? rect.height : this.canvas.clientHeight || 220;
    const dpr =
      typeof window !== 'undefined' && window.devicePixelRatio > 0
        ? window.devicePixelRatio
        : 1;

    if (
      width === this.cssWidth &&
      height === this.cssHeight &&
      dpr === this.dpr
    ) {
      return;
    }

    this.cssWidth = width;
    this.cssHeight = height;
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(width * dpr));
    this.canvas.height = Math.max(1, Math.round(height * dpr));

    if (this.backend === 'webgpu') {
      this.writeUniforms();
    }
    this.needsRender = true;
  }

  beginStroke(x: number, y: number, t: number): void {
    this.hasActiveStroke = true;
    this.activePointCount = 0;
    this.activeStrokeFloatStart = this.liveFloatCount;
    this.activeMinX = x;
    this.activeMinY = y;
    this.activeMaxX = x;
    this.activeMaxY = y;
    this.predictedFloatCount = 0;
    this.pushActivePoint(x, y, t);
    this.appendCapToLive(x, y, this.strokeWidth * 0.5);
    this.markInputPending();
  }

  appendPoint(x: number, y: number, t: number): void {
    if (!this.hasActiveStroke) {
      this.beginStroke(x, y, t);
      return;
    }
    const prevIdx = (this.activePointCount - 1) * 3;
    const prevX = this.activeStrokePoints[prevIdx] ?? x;
    const prevY = this.activeStrokePoints[prevIdx + 1] ?? y;
    const dx = x - prevX;
    const dy = y - prevY;
    if (dx * dx + dy * dy < 0.25) {
      return;
    }

    this.pushActivePoint(x, y, t);

    if (cachedTessellateFn !== null && this.activePointCount >= 2) {
      const wasmOk = this.tessellateActiveWithWasm();
      if (wasmOk) {
        this.markInputPending();
        return;
      }
    }

    const halfWidth = this.strokeWidth * 0.5;
    this.appendSegmentQuadToLive(prevX, prevY, x, y, halfWidth);
    this.appendCapToLive(x, y, halfWidth);
    this.markInputPending();
  }

  setPredictedPoints(samples: ReadonlyArray<{ x: number; y: number }>): void {
    this.predictedFloatCount = 0;
    if (
      !this.hasActiveStroke ||
      this.activePointCount === 0 ||
      samples.length === 0
    ) {
      this.needsRender = true;
      return;
    }

    const halfWidth = this.strokeWidth * 0.5;
    const lastIdx = (this.activePointCount - 1) * 3;
    let prevX = this.activeStrokePoints[lastIdx] ?? 0;
    let prevY = this.activeStrokePoints[lastIdx + 1] ?? 0;

    for (let i = 0; i < samples.length; i++) {
      const pt = samples[i];
      if (!pt) {
        continue;
      }
      this.appendSegmentQuadToPredicted(prevX, prevY, pt.x, pt.y, halfWidth);
      this.appendCapToPredicted(pt.x, pt.y, halfWidth);
      prevX = pt.x;
      prevY = pt.y;
    }
    this.needsRender = true;
  }

  setPredictedFromPointerEvents(
    predicted: readonly PointerEvent[],
    originX: number,
    originY: number,
  ): void {
    this.predictedFloatCount = 0;
    if (
      !this.hasActiveStroke ||
      this.activePointCount === 0 ||
      predicted.length === 0
    ) {
      this.needsRender = true;
      return;
    }

    const halfWidth = this.strokeWidth * 0.5;
    const lastIdx = (this.activePointCount - 1) * 3;
    let prevX = this.activeStrokePoints[lastIdx] ?? 0;
    let prevY = this.activeStrokePoints[lastIdx + 1] ?? 0;

    for (let i = 0; i < predicted.length; i++) {
      const pt = predicted[i];
      if (!pt) {
        continue;
      }
      const x = pt.clientX - originX;
      const y = pt.clientY - originY;
      this.appendSegmentQuadToPredicted(prevX, prevY, x, y, halfWidth);
      this.appendCapToPredicted(x, y, halfWidth);
      prevX = x;
      prevY = y;
    }
    this.needsRender = true;
  }

  clearPredicted(): void {
    if (this.predictedFloatCount > 0) {
      this.predictedFloatCount = 0;
      this.needsRender = true;
    }
  }

  endStroke(): void {
    if (!this.hasActiveStroke) {
      return;
    }
    this.hasActiveStroke = false;
    this.predictedFloatCount = 0;

    if (this.activePointCount > 0) {
      const pointsCopy = this.activeStrokePoints.slice(
        0,
        this.activePointCount * 3,
      );
      this.completedStrokes.push({
        points: pointsCopy,
        floatStart: this.activeStrokeFloatStart,
        floatCount: this.liveFloatCount - this.activeStrokeFloatStart,
        width: this.strokeWidth,
        minX: this.activeMinX,
        minY: this.activeMinY,
        maxX: this.activeMaxX,
        maxY: this.activeMaxY,
      });
    }
    this.activePointCount = 0;
    this.needsRender = true;
  }

  setLassoBox(
    rect: { x: number; y: number; w: number; h: number } | null,
  ): void {
    this.lassoRect = rect;
    this.needsRender = true;
  }

  eraseAt(x: number, y: number, radius = 10): boolean {
    const threshold = radius + this.strokeWidth * 0.5;
    const thresholdSq = threshold * threshold;
    let erased = false;

    for (let i = this.completedStrokes.length - 1; i >= 0; i--) {
      const stroke = this.completedStrokes[i];
      if (!stroke) {
        continue;
      }
      if (
        x < stroke.minX - threshold ||
        x > stroke.maxX + threshold ||
        y < stroke.minY - threshold ||
        y > stroke.maxY + threshold
      ) {
        continue;
      }
      const pointCount = stroke.points.length / 3;
      let hit = false;
      if (pointCount === 1) {
        const px = stroke.points[0] ?? 0;
        const py = stroke.points[1] ?? 0;
        const dx = x - px;
        const dy = y - py;
        hit = dx * dx + dy * dy <= thresholdSq;
      } else {
        for (let p = 0; p < pointCount - 1; p++) {
          const ax = stroke.points[p * 3] ?? 0;
          const ay = stroke.points[p * 3 + 1] ?? 0;
          const bx = stroke.points[(p + 1) * 3] ?? 0;
          const by = stroke.points[(p + 1) * 3 + 1] ?? 0;
          if (distToSegmentSq(x, y, ax, ay, bx, by) <= thresholdSq) {
            hit = true;
            break;
          }
        }
      }
      if (hit) {
        this.completedStrokes.splice(i, 1);
        erased = true;
      }
    }

    if (erased) {
      this.rebuildLiveVerticesFromCompleted();
      this.needsRender = true;
    }
    return erased;
  }

  undoLastStroke(): boolean {
    const popped = this.completedStrokes.pop();
    if (!popped) {
      return false;
    }
    this.liveFloatCount = popped.floatStart;
    this.dirtyFloatStart = Math.min(this.dirtyFloatStart, this.liveFloatCount);
    this.predictedFloatCount = 0;
    this.needsRender = true;
    return true;
  }

  clear(): void {
    this.hasActiveStroke = false;
    this.activePointCount = 0;
    this.completedStrokes.length = 0;
    this.liveFloatCount = 0;
    this.dirtyFloatStart = 0;
    this.predictedFloatCount = 0;
    this.lassoRect = null;
    this.needsRender = true;
  }

  getStats(): {
    backend: 'webgpu' | 'canvas2d' | 'uninitialized';
    liveVertexCount: number;
    predictedVertexCount: number;
    strokeCount: number;
  } {
    return {
      backend: this.backend,
      liveVertexCount: this.liveFloatCount / 2,
      predictedVertexCount: this.predictedFloatCount / 2,
      strokeCount:
        this.completedStrokes.length + (this.hasActiveStroke ? 1 : 0),
    };
  }

  destroy(): void {
    this.destroyed = true;
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.liveGpuBuffer?.destroy();
    this.predictedGpuBuffer?.destroy();
    this.liveUniformBuffer?.destroy();
    this.predictedUniformBuffer?.destroy();
    this.gpuDevice?.destroy();
    this.liveGpuBuffer = null;
    this.predictedGpuBuffer = null;
    this.liveUniformBuffer = null;
    this.predictedUniformBuffer = null;
    this.gpuDevice = null;
    this.gpuContext = null;
  }

  private markInputPending(): void {
    if (this.pendingInputStartMs === null) {
      this.pendingInputStartMs = performance.now();
    }
    this.needsRender = true;
  }

  private pushActivePoint(x: number, y: number, t: number): void {
    const needed = (this.activePointCount + 1) * 3;
    if (needed > this.activeStrokePoints.length) {
      const next = new Float32Array(nextPowerOfTwo(needed));
      next.set(this.activeStrokePoints.subarray(0, this.activePointCount * 3));
      this.activeStrokePoints = next;
    }
    const base = this.activePointCount * 3;
    this.activeStrokePoints[base] = x;
    this.activeStrokePoints[base + 1] = y;
    this.activeStrokePoints[base + 2] = t;
    this.activePointCount += 1;

    if (x < this.activeMinX) this.activeMinX = x;
    if (y < this.activeMinY) this.activeMinY = y;
    if (x > this.activeMaxX) this.activeMaxX = x;
    if (y > this.activeMaxY) this.activeMaxY = y;
  }

  private tessellateActiveWithWasm(): boolean {
    if (!cachedTessellateFn) {
      return false;
    }
    try {
      const slice = this.activeStrokePoints.subarray(
        0,
        this.activePointCount * 3,
      );
      const vertices =
        cachedTessellateFn.length >= 3
          ? cachedTessellateFn(slice, this.singleOffsetArray, this.strokeWidth)
          : cachedTessellateFn(slice, this.strokeWidth);
      if (vertices.length < 6 || vertices.length % 2 !== 0) {
        return false;
      }
      const endOffset = this.activeStrokeFloatStart + vertices.length;
      this.ensureLiveCapacity(endOffset);
      this.liveFloatBuffer.set(vertices, this.activeStrokeFloatStart);
      this.liveFloatCount = endOffset;
      this.dirtyFloatStart = Math.min(
        this.dirtyFloatStart,
        this.activeStrokeFloatStart,
      );
      return true;
    } catch {
      return false;
    }
  }

  private rebuildLiveVerticesFromCompleted(): void {
    this.liveFloatCount = 0;
    this.dirtyFloatStart = 0;

    for (let i = 0; i < this.completedStrokes.length; i++) {
      const stroke = this.completedStrokes[i];
      if (!stroke) {
        continue;
      }
      stroke.floatStart = this.liveFloatCount;
      const count = stroke.points.length / 3;
      const hw = stroke.width * 0.5;
      if (count > 0) {
        const x0 = stroke.points[0] ?? 0;
        const y0 = stroke.points[1] ?? 0;
        this.appendCapToLive(x0, y0, hw);
        for (let p = 1; p < count; p++) {
          const ax = stroke.points[(p - 1) * 3] ?? 0;
          const ay = stroke.points[(p - 1) * 3 + 1] ?? 0;
          const bx = stroke.points[p * 3] ?? 0;
          const by = stroke.points[p * 3 + 1] ?? 0;
          this.appendSegmentQuadToLive(ax, ay, bx, by, hw);
          this.appendCapToLive(bx, by, hw);
        }
      }
      stroke.floatCount = this.liveFloatCount - stroke.floatStart;
    }
  }

  private ensureLiveCapacity(requiredFloats: number): void {
    if (requiredFloats <= this.liveFloatBuffer.length) {
      return;
    }
    const nextCap = nextPowerOfTwo(requiredFloats);
    const next = new Float32Array(nextCap);
    next.set(this.liveFloatBuffer.subarray(0, this.liveFloatCount));
    this.liveFloatBuffer = next;
    this.liveGpuBufferNeedsRecreate = true;
    this.dirtyFloatStart = 0;
  }

  private ensurePredictedCapacity(requiredFloats: number): void {
    if (requiredFloats <= this.predictedFloatBuffer.length) {
      return;
    }
    const nextCap = nextPowerOfTwo(requiredFloats);
    const next = new Float32Array(nextCap);
    next.set(this.predictedFloatBuffer.subarray(0, this.predictedFloatCount));
    this.predictedFloatBuffer = next;
    this.predictedGpuBufferNeedsRecreate = true;
  }

  private appendSegmentQuadToLive(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    halfWidth: number,
  ): void {
    if (Math.hypot(x1 - x0, y1 - y0) < 0.0001) {
      return;
    }
    const start = this.liveFloatCount;
    this.ensureLiveCapacity(start + 12);
    this.writeSegmentQuad(
      this.liveFloatBuffer,
      start,
      x0,
      y0,
      x1,
      y1,
      halfWidth,
    );
    this.liveFloatCount = start + 12;
    this.dirtyFloatStart = Math.min(this.dirtyFloatStart, start);
  }

  private appendCapToLive(x: number, y: number, halfWidth: number): void {
    const floatsNeeded = CAP_SEGMENTS * 6;
    const start = this.liveFloatCount;
    this.ensureLiveCapacity(start + floatsNeeded);
    this.writeCapFan(this.liveFloatBuffer, start, x, y, halfWidth);
    this.liveFloatCount = start + floatsNeeded;
    this.dirtyFloatStart = Math.min(this.dirtyFloatStart, start);
  }

  private appendSegmentQuadToPredicted(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    halfWidth: number,
  ): void {
    const start = this.predictedFloatCount;
    this.ensurePredictedCapacity(start + 12);
    this.writeSegmentQuad(
      this.predictedFloatBuffer,
      start,
      x0,
      y0,
      x1,
      y1,
      halfWidth,
    );
    this.predictedFloatCount = start + 12;
  }

  private appendCapToPredicted(x: number, y: number, halfWidth: number): void {
    const floatsNeeded = CAP_SEGMENTS * 6;
    const start = this.predictedFloatCount;
    this.ensurePredictedCapacity(start + floatsNeeded);
    this.writeCapFan(this.predictedFloatBuffer, start, x, y, halfWidth);
    this.predictedFloatCount = start + floatsNeeded;
  }

  private writeSegmentQuad(
    buf: Float32Array,
    offset: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    halfWidth: number,
  ): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 0.0001) {
      buf.fill(0, offset, offset + 12);
      return;
    }
    const nx = (-dy / len) * halfWidth;
    const ny = (dx / len) * halfWidth;

    const ax = x0 + nx;
    const ay = y0 + ny;
    const bx = x0 - nx;
    const by = y0 - ny;
    const cx = x1 + nx;
    const cy = y1 + ny;
    const dxp = x1 - nx;
    const dyp = y1 - ny;

    buf[offset] = ax;
    buf[offset + 1] = ay;
    buf[offset + 2] = bx;
    buf[offset + 3] = by;
    buf[offset + 4] = cx;
    buf[offset + 5] = cy;
    buf[offset + 6] = bx;
    buf[offset + 7] = by;
    buf[offset + 8] = dxp;
    buf[offset + 9] = dyp;
    buf[offset + 10] = cx;
    buf[offset + 11] = cy;
  }

  private writeCapFan(
    buf: Float32Array,
    offset: number,
    cx: number,
    cy: number,
    radius: number,
  ): void {
    const step = (Math.PI * 2) / CAP_SEGMENTS;
    let cursor = offset;
    for (let i = 0; i < CAP_SEGMENTS; i++) {
      const a0 = i * step;
      const a1 = (i + 1) * step;
      buf[cursor] = cx;
      buf[cursor + 1] = cy;
      buf[cursor + 2] = cx + Math.cos(a0) * radius;
      buf[cursor + 3] = cy + Math.sin(a0) * radius;
      buf[cursor + 4] = cx + Math.cos(a1) * radius;
      buf[cursor + 5] = cy + Math.sin(a1) * radius;
      cursor += 6;
    }
  }

  private writeUniforms(): void {
    if (
      !this.gpuDevice ||
      !this.liveUniformBuffer ||
      !this.predictedUniformBuffer
    ) {
      return;
    }
    this.uniformStaging[0] = this.cssWidth;
    this.uniformStaging[1] = this.cssHeight;
    this.uniformStaging[2] = this.scrollOffsetX;
    this.uniformStaging[3] = 0;

    this.uniformStaging[4] = this.liveColor[0];
    this.uniformStaging[5] = this.liveColor[1];
    this.uniformStaging[6] = this.liveColor[2];
    this.uniformStaging[7] = this.liveColor[3];
    this.gpuDevice.queue.writeBuffer(
      this.liveUniformBuffer,
      0,
      this.uniformStaging,
      0,
      8,
    );

    this.uniformStaging[4] = this.predictedColor[0];
    this.uniformStaging[5] = this.predictedColor[1];
    this.uniformStaging[6] = this.predictedColor[2];
    this.uniformStaging[7] = this.predictedColor[3];
    this.gpuDevice.queue.writeBuffer(
      this.predictedUniformBuffer,
      0,
      this.uniformStaging,
      0,
      8,
    );
  }

  private startLoop(): void {
    if (this.rafId !== null || typeof requestAnimationFrame !== 'function') {
      return;
    }
    this.rafId = requestAnimationFrame(this.onFrame);
  }

  private readonly onFrame = (nowMs: number): void => {
    if (this.destroyed) {
      return;
    }
    this.perf.recordFrame(nowMs);
    if (this.needsRender) {
      this.renderFrame();
      this.needsRender = false;
      if (this.pendingInputStartMs !== null) {
        this.perf.recordPenLatency(
          Math.max(0, performance.now() - this.pendingInputStartMs),
        );
        this.pendingInputStartMs = null;
      }
    }
    this.rafId = requestAnimationFrame(this.onFrame);
  };

  private renderFrame(): void {
    if (this.backend === 'webgpu' && !this.gpuLost) {
      this.renderWebGPU();
      return;
    }
    this.renderCanvas2D();
  }

  private renderWebGPU(): void {
    if (
      !this.gpuDevice ||
      !this.gpuContext ||
      !this.gpuPipeline ||
      !this.liveBindGroup ||
      !this.predictedBindGroup
    ) {
      return;
    }

    if (this.liveGpuBufferNeedsRecreate || !this.liveGpuBuffer) {
      this.liveGpuBuffer?.destroy();
      this.liveGpuBuffer = this.gpuDevice.createBuffer({
        size: this.liveFloatBuffer.byteLength,
        usage: BUFFER_USAGE_VERTEX | BUFFER_USAGE_COPY_DST,
      });
      this.liveGpuBufferNeedsRecreate = false;
      this.dirtyFloatStart = 0;
    }

    if (this.dirtyFloatStart < this.liveFloatCount) {
      const count = this.liveFloatCount - this.dirtyFloatStart;
      this.gpuDevice.queue.writeBuffer(
        this.liveGpuBuffer,
        this.dirtyFloatStart * 4,
        this.liveFloatBuffer,
        this.dirtyFloatStart,
        count,
      );
      this.dirtyFloatStart = this.liveFloatCount;
    }

    if (this.predictedGpuBufferNeedsRecreate || !this.predictedGpuBuffer) {
      this.predictedGpuBuffer?.destroy();
      this.predictedGpuBuffer = this.gpuDevice.createBuffer({
        size: this.predictedFloatBuffer.byteLength,
        usage: BUFFER_USAGE_VERTEX | BUFFER_USAGE_COPY_DST,
      });
      this.predictedGpuBufferNeedsRecreate = false;
    }

    if (this.predictedFloatCount > 0) {
      this.gpuDevice.queue.writeBuffer(
        this.predictedGpuBuffer,
        0,
        this.predictedFloatBuffer,
        0,
        this.predictedFloatCount,
      );
    }

    const textureView = this.gpuContext.getCurrentTexture().createView();
    const encoder = this.gpuDevice.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: textureView,
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
    });

    pass.setPipeline(this.gpuPipeline);

    const liveVertexCount = Math.floor(this.liveFloatCount / 2);
    if (liveVertexCount > 0) {
      pass.setBindGroup(0, this.liveBindGroup);
      pass.setVertexBuffer(0, this.liveGpuBuffer);
      pass.draw(liveVertexCount, 1, 0, 0);
    }

    const predictedVertexCount = Math.floor(this.predictedFloatCount / 2);
    if (predictedVertexCount > 0) {
      pass.setBindGroup(0, this.predictedBindGroup);
      pass.setVertexBuffer(0, this.predictedGpuBuffer);
      pass.draw(predictedVertexCount, 1, 0, 0);
    }

    pass.end();
    this.gpuDevice.queue.submit([encoder.finish()]);
  }

  private renderCanvas2D(): void {
    const ctx = this.ctx2d;
    if (!ctx) {
      return;
    }
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.cssWidth, this.cssHeight);

    ctx.save();
    ctx.translate(-this.scrollOffsetX, 0);
    const r = Math.round(this.liveColor[0] * 255);
    const g = Math.round(this.liveColor[1] * 255);
    const b = Math.round(this.liveColor[2] * 255);
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${this.liveColor[3]})`;
    this.drawTriangles2D(ctx, this.liveFloatBuffer, this.liveFloatCount);

    if (this.predictedFloatCount > 0) {
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${this.predictedColor[3]})`;
      this.drawTriangles2D(
        ctx,
        this.predictedFloatBuffer,
        this.predictedFloatCount,
      );
    }
    ctx.restore();

    if (this.lassoRect) {
      ctx.strokeStyle = '#6EA8FE';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(
        this.lassoRect.x,
        this.lassoRect.y,
        this.lassoRect.w,
        this.lassoRect.h,
      );
      ctx.setLineDash([]);
    }
  }

  private drawTriangles2D(
    ctx: CanvasRenderingContext2D,
    buffer: Float32Array,
    floatCount: number,
  ): void {
    if (floatCount < 6) {
      return;
    }
    ctx.beginPath();
    for (let i = 0; i <= floatCount - 6; i += 6) {
      const x0 = buffer[i] ?? 0;
      const y0 = buffer[i + 1] ?? 0;
      const x1 = buffer[i + 2] ?? 0;
      const y1 = buffer[i + 3] ?? 0;
      const x2 = buffer[i + 4] ?? 0;
      const y2 = buffer[i + 5] ?? 0;
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.closePath();
    }
    ctx.fill();
  }
}
