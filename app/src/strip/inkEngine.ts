import type {
  CalibrationData,
  DetectedShapePayload,
  LayoutParamsInput,
  NormalizedWordPayload,
  NormalizeLinePayload,
  ShapeKindName,
  SizeLevelName,
  WasmDecodedStrokes,
} from '../ipc/types';

export interface SketchStrokeData {
  id: string;
  color: number;
  width: number;
  points: number[];
  svgPath: string;
}

interface InkCoreWasmModule {
  default?: () => Promise<unknown>;
  decode_strokes_flat?: (bytes: Uint8Array) => WasmDecodedStrokes;
  encode_strokes_flat?: (
    points: Float32Array,
    offsets: Uint32Array,
  ) => Uint8Array;
  outline_path_flat?: (
    points: Float32Array,
    offsets: Uint32Array,
    width: number,
  ) => string;
  outline_from_encoded_wasm?: (bytes: Uint8Array, width: number) => string;
  normalize_line_wasm?: (
    points: Float32Array,
    offsets: Uint32Array,
    forcedBreaks: Uint32Array,
    calibrationJson: string,
    paramsJson: string,
  ) => string;
  detect_shape_wasm?: (points: Float32Array, holdMs: number) => string;
  hit_test_flat?: (
    points: Float32Array,
    offsets: Uint32Array,
    x: number,
    y: number,
    radius: number,
  ) => Uint32Array;
  lasso_select_flat?: (
    points: Float32Array,
    offsets: Uint32Array,
    polygonPoints: Float32Array,
  ) => Uint32Array;
  join_encoded_words_wasm?: (
    encodedJson: string,
    gap: number,
    width: number,
  ) => string;
  split_encoded_word_wasm?: (bytes: Uint8Array, width: number) => string;
}

export interface InkEngineAdapter {
  normalizeLine: (
    strokes: Float32Array[],
    forcedBreaks: number[],
    calibration: CalibrationData,
    params: LayoutParamsInput,
  ) => Promise<NormalizeLinePayload>;
  detectShape: (
    points: Float32Array,
    holdMs: number,
  ) => Promise<DetectedShapePayload | null>;
  outlineStrokes: (strokes: Float32Array[], width: number) => Promise<string>;
  outlineFromEncoded: (
    encodedBytes: number[],
    width: number,
  ) => Promise<string>;
  encodeStrokes: (strokes: Float32Array[]) => Promise<number[]>;
  decodeStrokes: (encodedBytes: number[]) => Promise<Float32Array[]>;
  hitTestStrokes: (
    strokes: Float32Array[],
    x: number,
    y: number,
    radius: number,
  ) => Promise<number[]>;
  lassoSelectStrokes: (
    strokes: Float32Array[],
    polygon: Array<{ x: number; y: number }>,
  ) => Promise<number[]>;
  joinEncodedWords: (
    encodedList: number[][],
    gap: number,
    width: number,
  ) => Promise<NormalizedWordPayload | null>;
  splitEncodedWord: (
    encoded: number[],
    width: number,
  ) => Promise<NormalizedWordPayload[]>;
}

export interface InkEngineTiming {
  lastNormalizeMs: number;
  lastOutlineMs: number;
  lastOpenBatchMs: number;
  lastJoinMs: number;
  lastSplitMs: number;
  usingWasm: boolean;
}

const SIZE_LEVEL_FACTORS: Record<SizeLevelName, number> = {
  Small: 0.35,
  Body: 0.45,
  SubHeading: 0.75,
  Heading: 1.15,
};

const MAGIC_BYTES = [0x53, 0x55, 0x4d, 0x49] as const;

const wasmGlob = import.meta.glob<InkCoreWasmModule>(
  '../wasm/ink-core/ink_core.js',
);

let cachedWasmPromise: Promise<InkCoreWasmModule | null> | null = null;
let cachedWasmModule: InkCoreWasmModule | null = null;
let customAdapter: Partial<InkEngineAdapter> | null = null;

const timingState: InkEngineTiming = {
  lastNormalizeMs: 0,
  lastOutlineMs: 0,
  lastOpenBatchMs: 0,
  lastJoinMs: 0,
  lastSplitMs: 0,
  usingWasm: false,
};

async function ensureWasm(): Promise<InkCoreWasmModule | null> {
  if (cachedWasmModule !== null) {
    return cachedWasmModule;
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
      cachedWasmModule = mod;
      timingState.usingWasm = true;
      return mod;
    })
    .catch(() => null);
  return cachedWasmPromise;
}

function strokesToFlat(strokes: Float32Array[]): {
  points: Float32Array;
  offsets: Uint32Array;
} {
  let totalFloats = 0;
  for (const stroke of strokes) {
    totalFloats += Math.floor(stroke.length / 3) * 3;
  }
  const points = new Float32Array(totalFloats);
  const offsets = new Uint32Array(strokes.length);
  let pointCursor = 0;
  for (let i = 0; i < strokes.length; i += 1) {
    offsets[i] = pointCursor;
    const stroke = strokes[i];
    if (!stroke) {
      continue;
    }
    const aligned = Math.floor(stroke.length / 3) * 3;
    if (aligned > 0) {
      points.set(stroke.subarray(0, aligned), pointCursor * 3);
      pointCursor += aligned / 3;
    }
  }
  return { points, offsets };
}

function flatToStrokes(
  points: Float32Array,
  offsets: Uint32Array,
): Float32Array[] {
  const totalPoints = Math.floor(points.length / 3);
  const strokes: Float32Array[] = [];
  for (let i = 0; i < offsets.length; i += 1) {
    const start = offsets[i] ?? 0;
    const next =
      i + 1 < offsets.length ? (offsets[i + 1] ?? totalPoints) : totalPoints;
    const safeStart = Math.max(0, Math.min(start, totalPoints));
    const safeEnd = Math.max(safeStart, Math.min(next, totalPoints));
    strokes.push(points.slice(safeStart * 3, safeEnd * 3));
  }
  return strokes;
}

function quantizeCoord(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(-2147483648, Math.min(2147483647, Math.round(value * 10)));
}

function writeUvarint(out: number[], value: number): void {
  let v = value >>> 0;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
}

function writeZigzag(out: number[], value: number): void {
  const signed = Math.trunc(value);
  const encoded = signed >= 0 ? signed * 2 : -signed * 2 - 1;
  let v = encoded;
  while (v >= 0x80) {
    out.push((v % 0x80) | 0x80);
    v = Math.floor(v / 0x80);
  }
  out.push(v);
}

function writeI32Le(out: number[], value: number): void {
  const v = value | 0;
  out.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
}

function readUvarint(bytes: number[], cursor: { idx: number }): number | null {
  let result = 0;
  let factor = 1;
  while (cursor.idx < bytes.length) {
    const b = bytes[cursor.idx];
    cursor.idx += 1;
    if (b === undefined) {
      return null;
    }
    result += (b & 0x7f) * factor;
    if ((b & 0x80) === 0) {
      return result;
    }
    factor *= 128;
    if (factor > 4294967296 * 128) {
      return null;
    }
  }
  return null;
}

function readZigzag(bytes: number[], cursor: { idx: number }): number | null {
  const encoded = readUvarint(bytes, cursor);
  if (encoded === null) {
    return null;
  }
  return encoded % 2 === 0 ? encoded / 2 : -(encoded + 1) / 2;
}

function readI32Le(bytes: number[], cursor: { idx: number }): number | null {
  const i = cursor.idx;
  if (i + 4 > bytes.length) {
    return null;
  }
  const b0 = bytes[i] ?? 0;
  const b1 = bytes[i + 1] ?? 0;
  const b2 = bytes[i + 2] ?? 0;
  const b3 = bytes[i + 3] ?? 0;
  cursor.idx = i + 4;
  return b0 | (b1 << 8) | (b2 << 16) | (b3 << 24);
}

function hasFallbackMagic(bytes: number[]): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === MAGIC_BYTES[0] &&
    bytes[1] === MAGIC_BYTES[1] &&
    bytes[2] === MAGIC_BYTES[2] &&
    bytes[3] === MAGIC_BYTES[3]
  );
}

export function encodeStrokesFallback(strokes: Float32Array[]): number[] {
  const out: number[] = [...MAGIC_BYTES];
  writeUvarint(out, strokes.length);
  for (const stroke of strokes) {
    const pointCount = Math.floor(stroke.length / 3);
    writeUvarint(out, pointCount);
    if (pointCount === 0) {
      continue;
    }
    let prevX = quantizeCoord(stroke[0] ?? 0);
    let prevY = quantizeCoord(stroke[1] ?? 0);
    writeI32Le(out, prevX);
    writeI32Le(out, prevY);
    for (let i = 1; i < pointCount; i += 1) {
      const qx = quantizeCoord(stroke[i * 3] ?? 0);
      const qy = quantizeCoord(stroke[i * 3 + 1] ?? 0);
      writeZigzag(out, qx - prevX);
      writeZigzag(out, qy - prevY);
      prevX = qx;
      prevY = qy;
    }
  }
  return out;
}

export function decodeStrokesFallback(bytes: number[]): Float32Array[] {
  if (!hasFallbackMagic(bytes)) {
    return [];
  }
  const cursor = { idx: 4 };
  const strokeCount = readUvarint(bytes, cursor);
  if (strokeCount === null) {
    return [];
  }
  const strokes: Float32Array[] = [];
  for (let s = 0; s < strokeCount; s += 1) {
    const pointCount = readUvarint(bytes, cursor);
    if (pointCount === null) {
      return [];
    }
    if (pointCount === 0) {
      strokes.push(new Float32Array(0));
      continue;
    }
    const firstX = readI32Le(bytes, cursor);
    const firstY = readI32Le(bytes, cursor);
    if (firstX === null || firstY === null) {
      return [];
    }
    const pts = new Float32Array(pointCount * 3);
    let prevX = firstX;
    let prevY = firstY;
    pts[0] = prevX / 10;
    pts[1] = prevY / 10;
    pts[2] = 0;
    for (let p = 1; p < pointCount; p += 1) {
      const dx = readZigzag(bytes, cursor);
      const dy = readZigzag(bytes, cursor);
      if (dx === null || dy === null) {
        return [];
      }
      prevX += dx;
      prevY += dy;
      pts[p * 3] = prevX / 10;
      pts[p * 3 + 1] = prevY / 10;
      pts[p * 3 + 2] = 0;
    }
    strokes.push(pts);
  }
  return strokes;
}

function encodeStrokesWithLoadedWasm(strokes: Float32Array[]): number[] {
  if (
    cachedWasmModule &&
    typeof cachedWasmModule.encode_strokes_flat === 'function'
  ) {
    const { points, offsets } = strokesToFlat(strokes);
    return Array.from(cachedWasmModule.encode_strokes_flat(points, offsets));
  }
  return encodeStrokesFallback(strokes);
}

function decodeStrokesWithLoadedWasm(bytes: number[]): Float32Array[] {
  if (bytes.length === 0) {
    return [];
  }
  if (
    !hasFallbackMagic(bytes) &&
    cachedWasmModule &&
    typeof cachedWasmModule.decode_strokes_flat === 'function'
  ) {
    try {
      const decoded = cachedWasmModule.decode_strokes_flat(
        new Uint8Array(bytes),
      );
      try {
        return flatToStrokes(decoded.points(), decoded.offsets());
      } finally {
        decoded.free();
      }
    } catch {
      return [];
    }
  }
  return decodeStrokesFallback(bytes);
}

function fmt(value: number): string {
  const clean = Math.abs(value) < 0.005 ? 0 : value;
  return clean.toFixed(2);
}

export function outlineStrokesFallback(
  strokes: Float32Array[],
  width: number,
): string {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 2.2;
  const halfW = safeWidth * 0.5;
  const parts: string[] = [];
  const capSteps = 6;

  for (const stroke of strokes) {
    const count = Math.floor(stroke.length / 3);
    if (count === 0) {
      continue;
    }

    const dedupedX: number[] = [];
    const dedupedY: number[] = [];
    for (let i = 0; i < count; i += 1) {
      const x = stroke[i * 3] ?? 0;
      const y = stroke[i * 3 + 1] ?? 0;
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        continue;
      }
      const prevLen = dedupedX.length;
      if (prevLen === 0) {
        dedupedX.push(x);
        dedupedY.push(y);
      } else {
        const px = dedupedX[prevLen - 1] ?? x;
        const py = dedupedY[prevLen - 1] ?? y;
        if (Math.hypot(x - px, y - py) > 1e-4) {
          dedupedX.push(x);
          dedupedY.push(y);
        }
      }
    }

    const n = dedupedX.length;
    if (n === 0) {
      continue;
    }

    if (n === 1) {
      const cx = dedupedX[0] ?? 0;
      const cy = dedupedY[0] ?? 0;
      const segs = 8;
      const ring: string[] = [];
      for (let i = 0; i < segs; i += 1) {
        const angle = (i / segs) * Math.PI * 2;
        const px = cx + Math.cos(angle) * halfW;
        const py = cy + Math.sin(angle) * halfW;
        ring.push(`${i === 0 ? 'M' : 'L'} ${fmt(px)} ${fmt(py)}`);
      }
      ring.push('Z');
      parts.push(ring.join(' '));
      continue;
    }

    const segNx: number[] = [];
    const segNy: number[] = [];
    for (let i = 0; i < n - 1; i += 1) {
      const dx = (dedupedX[i + 1] ?? 0) - (dedupedX[i] ?? 0);
      const dy = (dedupedY[i + 1] ?? 0) - (dedupedY[i] ?? 0);
      const len = Math.hypot(dx, dy) || 1;
      segNx.push(-dy / len);
      segNy.push(dx / len);
    }

    const leftPts: Array<[number, number]> = [];
    const rightPts: Array<[number, number]> = [];
    for (let i = 0; i < n; i += 1) {
      const x = dedupedX[i] ?? 0;
      const y = dedupedY[i] ?? 0;
      let nx = 0;
      let ny = 0;
      if (i === 0) {
        nx = segNx[0] ?? 0;
        ny = segNy[0] ?? 0;
      } else if (i === n - 1) {
        nx = segNx[n - 2] ?? 0;
        ny = segNy[n - 2] ?? 0;
      } else {
        const ax = segNx[i - 1] ?? 0;
        const ay = segNy[i - 1] ?? 0;
        const bx = segNx[i] ?? 0;
        const by = segNy[i] ?? 0;
        const sx = ax + bx;
        const sy = ay + by;
        const sLen = Math.hypot(sx, sy);
        if (sLen < 0.2) {
          nx = bx;
          ny = by;
        } else {
          const ux = sx / sLen;
          const uy = sy / sLen;
          const dot = ux * bx + uy * by;
          const miter = Math.min(1.6, 1 / Math.max(0.5, dot));
          nx = ux * miter;
          ny = uy * miter;
        }
      }
      leftPts.push([x + nx * halfW, y + ny * halfW]);
      rightPts.push([x - nx * halfW, y - ny * halfW]);
    }

    const contour: string[] = [];
    for (let i = 0; i < leftPts.length; i += 1) {
      const pt = leftPts[i];
      if (!pt) {
        continue;
      }
      contour.push(`${i === 0 ? 'M' : 'L'} ${fmt(pt[0])} ${fmt(pt[1])}`);
    }

    const endX = dedupedX[n - 1] ?? 0;
    const endY = dedupedY[n - 1] ?? 0;
    const endDx = endX - (dedupedX[n - 2] ?? 0);
    const endDy = endY - (dedupedY[n - 2] ?? 0);
    const endAngle = Math.atan2(endDy, endDx);
    for (let step = 1; step < capSteps; step += 1) {
      const angle = endAngle + Math.PI * 0.5 - (step / capSteps) * Math.PI;
      contour.push(
        `L ${fmt(endX + Math.cos(angle) * halfW)} ${fmt(endY + Math.sin(angle) * halfW)}`,
      );
    }

    for (let i = rightPts.length - 1; i >= 0; i -= 1) {
      const pt = rightPts[i];
      if (!pt) {
        continue;
      }
      contour.push(`L ${fmt(pt[0])} ${fmt(pt[1])}`);
    }

    const startX = dedupedX[0] ?? 0;
    const startY = dedupedY[0] ?? 0;
    const startDx = (dedupedX[1] ?? 0) - startX;
    const startDy = (dedupedY[1] ?? 0) - startY;
    const startAngle = Math.atan2(startDy, startDx);
    for (let step = 1; step < capSteps; step += 1) {
      const angle = startAngle - Math.PI * 0.5 - (step / capSteps) * Math.PI;
      contour.push(
        `L ${fmt(startX + Math.cos(angle) * halfW)} ${fmt(startY + Math.sin(angle) * halfW)}`,
      );
    }

    contour.push('Z');
    parts.push(contour.join(' '));
  }

  return parts.join(' ');
}

function outlineStrokesWithLoadedWasm(
  strokes: Float32Array[],
  width: number,
): string {
  if (
    cachedWasmModule &&
    typeof cachedWasmModule.outline_path_flat === 'function'
  ) {
    const { points, offsets } = strokesToFlat(strokes);
    if (points.length === 0) {
      return '';
    }
    return cachedWasmModule.outline_path_flat(points, offsets, width);
  }
  return outlineStrokesFallback(strokes, width);
}

interface Pt {
  x: number;
  y: number;
  t: number;
}

function extractPoints(stroke: Float32Array): Pt[] {
  const count = Math.floor(stroke.length / 3);
  const pts: Pt[] = [];
  for (let i = 0; i < count; i += 1) {
    const x = stroke[i * 3] ?? 0;
    const y = stroke[i * 3 + 1] ?? 0;
    const t = stroke[i * 3 + 2] ?? 0;
    if (Number.isFinite(x) && Number.isFinite(y)) {
      pts.push({ x, y, t: Number.isFinite(t) ? t : 0 });
    }
  }
  return pts;
}

function pointsToFloat32(pts: Pt[]): Float32Array {
  const out = new Float32Array(pts.length * 3);
  for (let i = 0; i < pts.length; i += 1) {
    const p = pts[i];
    if (!p) {
      continue;
    }
    out[i * 3] = p.x;
    out[i * 3 + 1] = p.y;
    out[i * 3 + 2] = p.t;
  }
  return out;
}

function smoothStroke(pts: Pt[]): Pt[] {
  if (pts.length <= 1) {
    return pts.map((p) => ({ ...p }));
  }
  const filtered: Pt[] = [];
  const first = pts[0];
  if (first) {
    filtered.push({ ...first });
  }
  for (let i = 1; i < pts.length - 1; i += 1) {
    const prev = filtered[filtered.length - 1];
    const curr = pts[i];
    if (!prev || !curr) {
      continue;
    }
    if (Math.hypot(curr.x - prev.x, curr.y - prev.y) >= 0.5) {
      filtered.push({ ...curr });
    }
  }
  const last = pts[pts.length - 1];
  const tail = filtered[filtered.length - 1];
  if (last && (!tail || Math.hypot(last.x - tail.x, last.y - tail.y) >= 0.25)) {
    filtered.push({ ...last });
  }
  if (filtered.length <= 2) {
    return filtered;
  }

  const resampled: Pt[] = [];
  for (let i = 0; i < filtered.length - 1; i += 1) {
    const p0 = filtered[Math.max(0, i - 1)];
    const p1 = filtered[i];
    const p2 = filtered[i + 1];
    const p3 = filtered[Math.min(filtered.length - 1, i + 2)];
    if (!p0 || !p1 || !p2 || !p3) {
      continue;
    }
    const segLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const steps = Math.max(1, Math.round(segLen / 1.5));
    for (let s = 0; s < steps; s += 1) {
      const u = s / steps;
      const u2 = u * u;
      const u3 = u2 * u;
      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * u +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * u2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * u3);
      const y =
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * u +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * u2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * u3);
      const t = p1.t + (p2.t - p1.t) * u;
      resampled.push({ x, y, t });
    }
  }
  const finalPt = filtered[filtered.length - 1];
  if (finalPt) {
    resampled.push({ ...finalPt });
  }
  return resampled;
}

function detectScratchOut(
  strokes: Pt[][],
  xHeightEstimate: number,
): { x: number; y: number; w: number; h: number } | null {
  if (strokes.length !== 1) {
    return null;
  }
  const pts = strokes[0];
  if (!pts || pts.length < 5) {
    return null;
  }

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const bboxW = maxX - minX;
  const bboxH = maxY - minY;
  if (bboxW < 18 || bboxH >= Math.max(28, xHeightEstimate * 2.0)) {
    return null;
  }

  let dir = 0;
  let reversals = 0;
  let totalAbsDx = 0;
  let anchorX = pts[0]?.x ?? 0;

  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    if (!prev || !curr) {
      continue;
    }
    totalAbsDx += Math.abs(curr.x - prev.x);
    const deltaFromAnchor = curr.x - anchorX;
    if (Math.abs(deltaFromAnchor) >= 2.5) {
      const nextDir = deltaFromAnchor > 0 ? 1 : -1;
      if (dir !== 0 && nextDir !== dir) {
        reversals += 1;
      }
      dir = nextDir;
      anchorX = curr.x;
    }
  }

  if (reversals >= 4 && totalAbsDx >= bboxW * 1.8) {
    return { x: minX, y: minY, w: bboxW, h: bboxH };
  }
  return null;
}

function median(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? 0;
  }
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) * 0.5;
}

function computeCoreZone(
  strokes: Pt[][],
  priorXHeight: number,
): { hMeasured: number; baseline: number } {
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const strokeBottoms: number[] = [];
  const strokeHeights: number[] = [];

  for (const pts of strokes) {
    if (pts.length === 0) {
      continue;
    }
    let sMinY = Number.POSITIVE_INFINITY;
    let sMaxY = Number.NEGATIVE_INFINITY;
    for (const p of pts) {
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
      if (p.y < sMinY) sMinY = p.y;
      if (p.y > sMaxY) sMaxY = p.y;
    }
    strokeBottoms.push(sMaxY);
    strokeHeights.push(Math.max(1, sMaxY - sMinY));
  }

  const safePrior = Math.max(8, priorXHeight);
  const fallbackBottom =
    strokeBottoms.length > 0 ? median(strokeBottoms) : maxY;
  const fallbackHeight =
    strokeHeights.length > 0
      ? Math.max(4, median(strokeHeights) * 0.6)
      : safePrior;

  if (!Number.isFinite(minY) || !Number.isFinite(maxY)) {
    return { hMeasured: safePrior, baseline: 0 };
  }

  const binStart = Math.floor(minY);
  const binEnd = Math.ceil(maxY);
  const binCount = Math.max(1, binEnd - binStart + 1);
  const hist = new Float64Array(binCount);

  for (const pts of strokes) {
    for (let i = 0; i < pts.length; i += 1) {
      const a = pts[i];
      if (!a) {
        continue;
      }
      if (i === 0 && pts.length === 1) {
        const idx = Math.max(
          0,
          Math.min(binCount - 1, Math.round(a.y) - binStart),
        );
        hist[idx] = (hist[idx] ?? 0) + 1;
        continue;
      }
      const b = pts[i + 1];
      if (!b) {
        continue;
      }
      const segLen = Math.hypot(b.x - a.x, b.y - a.y);
      const midY = (a.y + b.y) * 0.5;
      const idx = Math.max(
        0,
        Math.min(binCount - 1, Math.round(midY) - binStart),
      );
      hist[idx] = (hist[idx] ?? 0) + Math.max(0.25, segLen);
    }
  }

  let peak = 0;
  for (let i = 0; i < binCount; i += 1) {
    const v = hist[i] ?? 0;
    if (v > peak) {
      peak = v;
    }
  }

  const threshold = peak * 0.4;
  let coreTopIdx = -1;
  let coreBottomIdx = -1;
  for (let i = 0; i < binCount; i += 1) {
    if ((hist[i] ?? 0) >= threshold && peak > 0) {
      if (coreTopIdx === -1) {
        coreTopIdx = i;
      }
      coreBottomIdx = i;
    }
  }

  if (coreTopIdx === -1 || coreBottomIdx === -1) {
    return { hMeasured: safePrior, baseline: fallbackBottom };
  }

  const coreTop = binStart + coreTopIdx;
  const coreBottom = binStart + coreBottomIdx + 1;
  const rawMeasured = coreBottom - coreTop;

  if (rawMeasured < 0.4 * safePrior || rawMeasured > 2.5 * safePrior) {
    const blended = safePrior > 0 ? safePrior : fallbackHeight;
    return {
      hMeasured: Math.max(6, blended),
      baseline: fallbackBottom,
    };
  }

  return {
    hMeasured: Math.max(6, rawMeasured),
    baseline: coreBottom,
  };
}

function estimateAndCorrectSlant(
  strokes: Pt[][],
  baseline: number,
  priorSlantDeg: number,
  applyCorrection: boolean,
): { strokes: Pt[][]; slantDeg: number } {
  const maxTan = Math.tan((35 * Math.PI) / 180);
  let weightedAngleSum = 0;
  let totalWeight = 0;

  for (const pts of strokes) {
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i];
      const b = pts[i + 1];
      if (!a || !b) {
        continue;
      }
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const absDy = Math.abs(dy);
      if (absDy < 1.5 || Math.abs(dx) > absDy * maxTan) {
        continue;
      }
      const len = Math.hypot(dx, dy);
      const signedDx = dy < 0 ? dx : -dx;
      const angleDeg = (Math.atan2(signedDx, absDy) * 180) / Math.PI;
      weightedAngleSum += angleDeg * len;
      totalWeight += len;
    }
  }

  const measuredSlant =
    totalWeight > 0 ? weightedAngleSum / totalWeight : priorSlantDeg;
  const blended = 0.7 * measuredSlant + 0.3 * priorSlantDeg;
  const clampedDeg = Math.max(-15, Math.min(15, blended));

  if (!applyCorrection || Math.abs(clampedDeg) < 0.25) {
    return { strokes, slantDeg: clampedDeg };
  }

  const shear = Math.tan((clampedDeg * Math.PI) / 180);
  const corrected = strokes.map((pts) =>
    pts.map((p) => ({
      x: p.x - (baseline - p.y) * shear,
      y: p.y,
      t: p.t,
    })),
  );
  return { strokes: corrected, slantDeg: clampedDeg };
}

interface IndexedStroke {
  originalIndex: number;
  pts: Pt[];
  rawPts: Pt[];
  minX: number;
  maxX: number;
}

function buildNormalizedWord(
  strokes: Pt[][],
  rawStrokes: Pt[][],
  scale: number,
  lineBaseline: number,
  strokeWidth: number,
): NormalizedWordPayload {
  const scaledStrokes = strokes.map((pts) =>
    pts.map((p) => ({
      x: p.x * scale,
      y: (p.y - lineBaseline) * scale,
      t: p.t,
    })),
  );
  const scaledRaw = rawStrokes.map((pts) =>
    pts.map((p) => ({
      x: p.x * scale,
      y: (p.y - lineBaseline) * scale,
      t: p.t,
    })),
  );

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const pts of scaledStrokes) {
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 0;
    minY = 0;
    maxY = 0;
  }

  const shiftX = -minX;

  const placedFloats = scaledStrokes.map((pts) =>
    pointsToFloat32(pts.map((p) => ({ x: p.x + shiftX, y: p.y, t: p.t }))),
  );
  const placedRawFloats = scaledRaw.map((pts) =>
    pointsToFloat32(pts.map((p) => ({ x: p.x + shiftX, y: p.y, t: p.t }))),
  );

  const width = Math.max(0, maxX - minX);
  const height = Math.max(1, maxY - minY);
  const baseline = Math.max(0, -minY);

  return {
    width,
    height,
    baseline,
    svgPath: outlineStrokesWithLoadedWasm(placedFloats, strokeWidth),
    strokesBytes: encodeStrokesWithLoadedWasm(placedFloats),
    rawStrokesBytes: encodeStrokesWithLoadedWasm(placedRawFloats),
  };
}

function normalizeLineFallback(
  strokes: Float32Array[],
  forcedBreaks: number[],
  calibration: CalibrationData,
  params: LayoutParamsInput,
): NormalizeLinePayload {
  const rawExtracted = strokes
    .map(extractPoints)
    .filter((pts) => pts.length > 0);
  if (rawExtracted.length === 0) {
    return { kind: 'empty' };
  }

  const smoothed = rawExtracted.map(smoothStroke);
  const scratchRect = detectScratchOut(smoothed, calibration.xHeight);
  if (scratchRect !== null) {
    return { kind: 'scratchOut', hitRect: scratchRect };
  }

  const { hMeasured, baseline } = computeCoreZone(
    smoothed,
    calibration.xHeight,
  );
  const { strokes: slantCorrected, slantDeg } = estimateAndCorrectSlant(
    smoothed,
    baseline,
    calibration.slantDeg,
    params.slantCorrection,
  );

  const indexed: IndexedStroke[] = [];
  for (let i = 0; i < slantCorrected.length; i += 1) {
    const pts = slantCorrected[i];
    const rawPts = rawExtracted[i];
    if (!pts || !rawPts || pts.length === 0) {
      continue;
    }
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
    }
    indexed.push({ originalIndex: i, pts, rawPts, minX, maxX });
  }

  const forcedBreakSet = new Set(
    forcedBreaks.filter((idx) => Number.isFinite(idx) && idx > 0),
  );

  interface WordGroup {
    strokes: Pt[][];
    rawStrokes: Pt[][];
    minX: number;
    maxX: number;
  }

  const gapThreshold =
    calibration.samples > 0 ? calibration.wordGap : 0.6 * hMeasured;

  const groups: WordGroup[] = [];
  for (let i = 0; i < indexed.length; i += 1) {
    const item = indexed[i];
    if (!item) {
      continue;
    }
    const prev = groups[groups.length - 1];
    const isForcedBreak = forcedBreakSet.has(item.originalIndex);
    if (!prev || isForcedBreak) {
      groups.push({
        strokes: [item.pts],
        rawStrokes: [item.rawPts],
        minX: item.minX,
        maxX: item.maxX,
      });
      continue;
    }
    const gap = item.minX - prev.maxX;
    if (gap > gapThreshold) {
      groups.push({
        strokes: [item.pts],
        rawStrokes: [item.rawPts],
        minX: item.minX,
        maxX: item.maxX,
      });
    } else {
      prev.strokes.push(item.pts);
      prev.rawStrokes.push(item.rawPts);
      prev.minX = Math.min(prev.minX, item.minX);
      prev.maxX = Math.max(prev.maxX, item.maxX);
    }
  }

  const factor = SIZE_LEVEL_FACTORS[params.level];
  const scale = (factor * params.ruleSpacing) / Math.max(1, hMeasured);

  const words = groups.map((group) =>
    buildNormalizedWord(
      group.strokes,
      group.rawStrokes,
      scale,
      baseline,
      params.strokeWidth,
    ),
  );

  const observedGaps: number[] = [];
  for (let i = 1; i < groups.length; i += 1) {
    const prev = groups[i - 1];
    const curr = groups[i];
    if (prev && curr) {
      const g = curr.minX - prev.maxX;
      if (g > 0) {
        observedGaps.push(g);
      }
    }
  }

  const alpha = 0.1;
  const nextXHeight =
    calibration.samples === 0
      ? hMeasured
      : (1 - alpha) * calibration.xHeight + alpha * hMeasured;
  const nextSlant =
    calibration.samples === 0
      ? slantDeg
      : (1 - alpha) * calibration.slantDeg + alpha * slantDeg;
  const nextWordGap =
    observedGaps.length > 0
      ? calibration.samples === 0
        ? median(observedGaps)
        : (1 - alpha) * calibration.wordGap + alpha * median(observedGaps)
      : calibration.samples === 0
        ? 0.6 * nextXHeight
        : calibration.wordGap;

  return {
    kind: 'words',
    words,
    updatedCalibration: {
      xHeight: Math.max(8, Math.min(160, nextXHeight)),
      slantDeg: Math.max(-15, Math.min(15, nextSlant)),
      wordGap: Math.max(4, Math.min(120, nextWordGap)),
      samples: calibration.samples + 1,
    },
  };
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
  if (lenSq <= 1e-6) {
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

function hitTestStrokesFallback(
  strokes: Float32Array[],
  x: number,
  y: number,
  radius: number,
): number[] {
  const rSq = radius * radius;
  const hitIndices: number[] = [];
  for (let s = 0; s < strokes.length; s += 1) {
    const stroke = strokes[s];
    if (!stroke) {
      continue;
    }
    const count = Math.floor(stroke.length / 3);
    if (count === 0) {
      continue;
    }
    let hit = false;
    if (count === 1) {
      const dx = (stroke[0] ?? 0) - x;
      const dy = (stroke[1] ?? 0) - y;
      hit = dx * dx + dy * dy <= rSq;
    } else {
      for (let i = 0; i < count - 1; i += 1) {
        const ax = stroke[i * 3] ?? 0;
        const ay = stroke[i * 3 + 1] ?? 0;
        const bx = stroke[(i + 1) * 3] ?? 0;
        const by = stroke[(i + 1) * 3 + 1] ?? 0;
        if (distToSegmentSq(x, y, ax, ay, bx, by) <= rSq) {
          hit = true;
          break;
        }
      }
    }
    if (hit) {
      hitIndices.push(s);
    }
  }
  return hitIndices;
}

export function pointInPolygon(
  px: number,
  py: number,
  polygon: ReadonlyArray<{ x: number; y: number }>,
): boolean {
  if (polygon.length < 3) {
    return false;
  }
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const pi = polygon[i];
    const pj = polygon[j];
    if (!pi || !pj) {
      continue;
    }
    const xi = pi.x;
    const yi = pi.y;
    const xj = pj.x;
    const yj = pj.y;
    const intersects =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi || 1e-9) + xi;
    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

function lassoSelectStrokesFallback(
  strokes: Float32Array[],
  polygon: Array<{ x: number; y: number }>,
): number[] {
  if (polygon.length < 3) {
    return [];
  }
  const selected: number[] = [];
  for (let s = 0; s < strokes.length; s += 1) {
    const stroke = strokes[s];
    if (!stroke) {
      continue;
    }
    const count = Math.floor(stroke.length / 3);
    for (let i = 0; i < count; i += 1) {
      const px = stroke[i * 3] ?? 0;
      const py = stroke[i * 3 + 1] ?? 0;
      if (pointInPolygon(px, py, polygon)) {
        selected.push(s);
        break;
      }
    }
  }
  return selected;
}

function measureStrokesBounds(strokes: Float32Array[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  hasPoints: boolean;
} {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let hasPoints = false;
  for (const stroke of strokes) {
    const count = Math.floor(stroke.length / 3);
    for (let i = 0; i < count; i += 1) {
      const x = stroke[i * 3] ?? 0;
      const y = stroke[i * 3 + 1] ?? 0;
      hasPoints = true;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return { minX, minY, maxX, maxY, hasPoints };
}

function translateStrokes(
  strokes: Float32Array[],
  dx: number,
  dy: number,
): Float32Array[] {
  return strokes.map((stroke) => {
    const out = new Float32Array(stroke.length);
    const count = Math.floor(stroke.length / 3);
    for (let i = 0; i < count; i += 1) {
      out[i * 3] = (stroke[i * 3] ?? 0) + dx;
      out[i * 3 + 1] = (stroke[i * 3 + 1] ?? 0) + dy;
      out[i * 3 + 2] = stroke[i * 3 + 2] ?? 0;
    }
    return out;
  });
}

function buildPayloadFromBoxedStrokes(
  strokes: Float32Array[],
  width: number,
): NormalizedWordPayload {
  const bounds = measureStrokesBounds(strokes);
  const placed = bounds.hasPoints
    ? translateStrokes(strokes, -bounds.minX, 0)
    : [];
  const totalW = bounds.hasPoints ? Math.max(0, bounds.maxX - bounds.minX) : 0;
  const totalH = bounds.hasPoints ? Math.max(1, bounds.maxY - bounds.minY) : 1;
  const baseline = bounds.hasPoints ? Math.max(0, -bounds.minY) : 0;
  const encoded = encodeStrokesWithLoadedWasm(placed);
  return {
    width: totalW,
    height: totalH,
    baseline,
    svgPath: outlineStrokesWithLoadedWasm(placed, width),
    strokesBytes: encoded,
    rawStrokesBytes: encoded,
  };
}

function joinEncodedWordsFallback(
  encodedList: number[][],
  gap: number,
  width: number,
): NormalizedWordPayload | null {
  if (encodedList.length === 0) {
    return null;
  }
  const merged: Float32Array[] = [];
  let cursorX = 0;

  for (const encoded of encodedList) {
    const strokes = decodeStrokesWithLoadedWasm(encoded);
    const bounds = measureStrokesBounds(strokes);
    if (!bounds.hasPoints) {
      continue;
    }
    const shifted = translateStrokes(strokes, cursorX - bounds.minX, 0);
    for (const s of shifted) {
      merged.push(s);
    }
    cursorX += Math.max(0, bounds.maxX - bounds.minX) + Math.max(0, gap);
  }

  if (merged.length === 0) {
    return null;
  }

  return buildPayloadFromBoxedStrokes(merged, width);
}

function splitEncodedWordFallback(
  encoded: number[],
  width: number,
): NormalizedWordPayload[] {
  const strokes = decodeStrokesWithLoadedWasm(encoded);
  if (strokes.length === 0) {
    return [];
  }
  if (strokes.length === 1) {
    return [buildPayloadFromBoxedStrokes(strokes, width)];
  }

  const meta = strokes
    .map((stroke) => {
      const b = measureStrokesBounds([stroke]);
      return {
        stroke,
        minX: b.hasPoints ? b.minX : 0,
        maxX: b.hasPoints ? b.maxX : 0,
        cx: b.hasPoints ? (b.minX + b.maxX) * 0.5 : 0,
      };
    })
    .sort((a, b) => a.minX - b.minX || a.cx - b.cx);

  interface GroupSpan {
    strokes: Float32Array[];
    minX: number;
    maxX: number;
  }
  const groups: GroupSpan[] = [];
  for (const item of meta) {
    const prev = groups[groups.length - 1];
    if (!prev || item.minX > prev.maxX) {
      groups.push({
        strokes: [item.stroke],
        minX: item.minX,
        maxX: item.maxX,
      });
    } else {
      prev.strokes.push(item.stroke);
      prev.maxX = Math.max(prev.maxX, item.maxX);
    }
  }

  if (groups.length >= 2) {
    let bestSplitIdx = 1;
    let bestGap = Number.NEGATIVE_INFINITY;
    for (let i = 1; i < groups.length; i += 1) {
      const left = groups[i - 1];
      const right = groups[i];
      if (!left || !right) {
        continue;
      }
      const gap = right.minX - left.maxX;
      if (gap > bestGap) {
        bestGap = gap;
        bestSplitIdx = i;
      }
    }
    const leftStrokes = groups.slice(0, bestSplitIdx).flatMap((g) => g.strokes);
    const rightStrokes = groups.slice(bestSplitIdx).flatMap((g) => g.strokes);
    return [
      buildPayloadFromBoxedStrokes(leftStrokes, width),
      buildPayloadFromBoxedStrokes(rightStrokes, width),
    ];
  }

  const ordered = meta.map((m) => m.stroke);
  let splitStrokeIdx = Math.floor(ordered.length / 2);
  let bestCenterGap = Number.NEGATIVE_INFINITY;
  for (let i = 1; i < meta.length; i += 1) {
    const prev = meta[i - 1];
    const curr = meta[i];
    if (!prev || !curr) {
      continue;
    }
    const gap = curr.cx - prev.cx;
    if (gap > bestCenterGap) {
      bestCenterGap = gap;
      splitStrokeIdx = i;
    }
  }
  splitStrokeIdx = Math.max(1, Math.min(ordered.length - 1, splitStrokeIdx));
  return [
    buildPayloadFromBoxedStrokes(ordered.slice(0, splitStrokeIdx), width),
    buildPayloadFromBoxedStrokes(ordered.slice(splitStrokeIdx), width),
  ];
}

export function rescaleEncodedWordSync(
  encodedBytes: number[],
  ratio: number,
  width: number,
): { strokesBytes: number[]; svgPath: string } {
  const strokes = decodeStrokesWithLoadedWasm(encodedBytes);
  if (strokes.length === 0) {
    return { strokesBytes: [...encodedBytes], svgPath: '' };
  }
  const scaled = strokes.map((stroke) => {
    const out = new Float32Array(stroke.length);
    const count = Math.floor(stroke.length / 3);
    for (let i = 0; i < count; i += 1) {
      out[i * 3] = (stroke[i * 3] ?? 0) * ratio;
      out[i * 3 + 1] = (stroke[i * 3 + 1] ?? 0) * ratio;
      out[i * 3 + 2] = stroke[i * 3 + 2] ?? 0;
    }
    return out;
  });
  return {
    strokesBytes: encodeStrokesWithLoadedWasm(scaled),
    svgPath: outlineStrokesWithLoadedWasm(scaled, width),
  };
}

export async function normalizeLine(
  strokes: Float32Array[],
  forcedBreaks: number[],
  calibration: CalibrationData,
  params: LayoutParamsInput,
): Promise<NormalizeLinePayload> {
  const t0 = performance.now();
  try {
    if (customAdapter?.normalizeLine) {
      return await customAdapter.normalizeLine(
        strokes,
        forcedBreaks,
        calibration,
        params,
      );
    }
    const mod = await ensureWasm();
    if (mod && typeof mod.normalize_line_wasm === 'function') {
      try {
        const { points, offsets } = strokesToFlat(strokes);
        const breaks = new Uint32Array(forcedBreaks);
        const raw = mod.normalize_line_wasm(
          points,
          offsets,
          breaks,
          JSON.stringify(calibration),
          JSON.stringify(params),
        );
        const parsed = JSON.parse(raw) as NormalizeLinePayload;
        if (parsed && typeof parsed.kind === 'string') {
          return parsed;
        }
      } catch {
        return normalizeLineFallback(
          strokes,
          forcedBreaks,
          calibration,
          params,
        );
      }
    }
    return normalizeLineFallback(strokes, forcedBreaks, calibration, params);
  } finally {
    timingState.lastNormalizeMs = performance.now() - t0;
  }
}

export async function outlineFromEncoded(
  encodedBytes: number[],
  width: number,
): Promise<string> {
  const t0 = performance.now();
  try {
    if (customAdapter?.outlineFromEncoded) {
      return await customAdapter.outlineFromEncoded(encodedBytes, width);
    }
    if (encodedBytes.length === 0) {
      return '';
    }
    const mod = await ensureWasm();
    if (
      mod &&
      !hasFallbackMagic(encodedBytes) &&
      typeof mod.outline_from_encoded_wasm === 'function'
    ) {
      try {
        return mod.outline_from_encoded_wasm(
          new Uint8Array(encodedBytes),
          width,
        );
      } catch {
        return '';
      }
    }
    if (
      mod &&
      !hasFallbackMagic(encodedBytes) &&
      typeof mod.decode_strokes_flat === 'function' &&
      typeof mod.outline_path_flat === 'function'
    ) {
      try {
        const decoded = mod.decode_strokes_flat(new Uint8Array(encodedBytes));
        try {
          const pts = decoded.points();
          const offs = decoded.offsets();
          if (pts.length === 0) {
            return '';
          }
          return mod.outline_path_flat(pts, offs, width);
        } finally {
          decoded.free();
        }
      } catch {
        return '';
      }
    }
    const strokes = decodeStrokesFallback(encodedBytes);
    return outlineStrokesFallback(strokes, width);
  } finally {
    timingState.lastOutlineMs = performance.now() - t0;
  }
}

export async function encodeStrokes(
  strokes: Float32Array[],
): Promise<number[]> {
  if (customAdapter?.encodeStrokes) {
    return customAdapter.encodeStrokes(strokes);
  }
  const mod = await ensureWasm();
  if (mod && typeof mod.encode_strokes_flat === 'function') {
    const { points, offsets } = strokesToFlat(strokes);
    return Array.from(mod.encode_strokes_flat(points, offsets));
  }
  return encodeStrokesFallback(strokes);
}

export async function decodeStrokes(
  encodedBytes: number[],
): Promise<Float32Array[]> {
  if (customAdapter?.decodeStrokes) {
    return customAdapter.decodeStrokes(encodedBytes);
  }
  if (encodedBytes.length === 0) {
    return [];
  }
  const mod = await ensureWasm();
  if (
    mod &&
    !hasFallbackMagic(encodedBytes) &&
    typeof mod.decode_strokes_flat === 'function'
  ) {
    try {
      const decoded = mod.decode_strokes_flat(new Uint8Array(encodedBytes));
      try {
        return flatToStrokes(decoded.points(), decoded.offsets());
      } finally {
        decoded.free();
      }
    } catch {
      return [];
    }
  }
  return decodeStrokesFallback(encodedBytes);
}

export async function hitTestStrokes(
  strokes: Float32Array[],
  x: number,
  y: number,
  radius: number,
): Promise<number[]> {
  if (customAdapter?.hitTestStrokes) {
    return customAdapter.hitTestStrokes(strokes, x, y, radius);
  }
  const mod = await ensureWasm();
  if (mod && typeof mod.hit_test_flat === 'function') {
    try {
      const { points, offsets } = strokesToFlat(strokes);
      return Array.from(mod.hit_test_flat(points, offsets, x, y, radius));
    } catch {
      return hitTestStrokesFallback(strokes, x, y, radius);
    }
  }
  return hitTestStrokesFallback(strokes, x, y, radius);
}

export async function lassoSelectStrokes(
  strokes: Float32Array[],
  polygon: Array<{ x: number; y: number }>,
): Promise<number[]> {
  if (customAdapter?.lassoSelectStrokes) {
    return customAdapter.lassoSelectStrokes(strokes, polygon);
  }
  const mod = await ensureWasm();
  if (mod && typeof mod.lasso_select_flat === 'function') {
    try {
      const { points, offsets } = strokesToFlat(strokes);
      const polyFlat = new Float32Array(polygon.length * 2);
      for (let i = 0; i < polygon.length; i += 1) {
        polyFlat[i * 2] = polygon[i]?.x ?? 0;
        polyFlat[i * 2 + 1] = polygon[i]?.y ?? 0;
      }
      return Array.from(mod.lasso_select_flat(points, offsets, polyFlat));
    } catch {
      return lassoSelectStrokesFallback(strokes, polygon);
    }
  }
  return lassoSelectStrokesFallback(strokes, polygon);
}

export async function joinEncodedWords(
  encodedList: number[][],
  gap: number,
  width: number,
): Promise<NormalizedWordPayload | null> {
  const t0 = performance.now();
  try {
    if (customAdapter?.joinEncodedWords) {
      return await customAdapter.joinEncodedWords(encodedList, gap, width);
    }
    const mod = await ensureWasm();
    if (
      mod &&
      typeof mod.join_encoded_words_wasm === 'function' &&
      encodedList.every((b) => !hasFallbackMagic(b))
    ) {
      try {
        const raw = mod.join_encoded_words_wasm(
          JSON.stringify(encodedList),
          gap,
          width,
        );
        return JSON.parse(raw) as NormalizedWordPayload | null;
      } catch {
        return joinEncodedWordsFallback(encodedList, gap, width);
      }
    }
    return joinEncodedWordsFallback(encodedList, gap, width);
  } finally {
    timingState.lastJoinMs = performance.now() - t0;
  }
}

export async function splitEncodedWord(
  encoded: number[],
  width: number,
): Promise<NormalizedWordPayload[]> {
  const t0 = performance.now();
  try {
    if (customAdapter?.splitEncodedWord) {
      return await customAdapter.splitEncodedWord(encoded, width);
    }
    const mod = await ensureWasm();
    if (
      mod &&
      !hasFallbackMagic(encoded) &&
      typeof mod.split_encoded_word_wasm === 'function'
    ) {
      try {
        const raw = mod.split_encoded_word_wasm(new Uint8Array(encoded), width);
        const parsed = JSON.parse(raw) as NormalizedWordPayload[];
        if (Array.isArray(parsed)) {
          return parsed;
        }
      } catch {
        return splitEncodedWordFallback(encoded, width);
      }
    }
    return splitEncodedWordFallback(encoded, width);
  } finally {
    timingState.lastSplitMs = performance.now() - t0;
  }
}

const SHAPE_HOLD_THRESHOLD_MS = 400;

interface SimplePt {
  x: number;
  y: number;
}

function dedupeShapePoints(raw: Pt[]): SimplePt[] {
  if (raw.length === 0) {
    return [];
  }
  const out: SimplePt[] = [];
  const first = raw[0];
  if (first) {
    out.push({ x: first.x, y: first.y });
  }
  for (let i = 1; i < raw.length - 1; i += 1) {
    const curr = raw[i];
    const prev = out[out.length - 1];
    if (!curr || !prev) {
      continue;
    }
    if (Math.hypot(curr.x - prev.x, curr.y - prev.y) >= 0.5) {
      out.push({ x: curr.x, y: curr.y });
    }
  }
  const last = raw[raw.length - 1];
  const tail = out[out.length - 1];
  if (last && (!tail || Math.hypot(last.x - tail.x, last.y - tail.y) >= 0.25)) {
    out.push({ x: last.x, y: last.y });
  }
  return out;
}

function polylineLength(pts: ReadonlyArray<SimplePt>): number {
  let len = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1];
    const b = pts[i];
    if (a && b) {
      len += Math.hypot(b.x - a.x, b.y - a.y);
    }
  }
  return len;
}

function resamplePolylineToTriplets(
  vertices: ReadonlyArray<SimplePt>,
  stepPx = 4,
): number[] {
  const out: number[] = [];
  if (vertices.length === 0) {
    return out;
  }
  const first = vertices[0];
  if (!first) {
    return out;
  }
  out.push(first.x, first.y, 0);
  for (let i = 1; i < vertices.length; i += 1) {
    const a = vertices[i - 1];
    const b = vertices[i];
    if (!a || !b) {
      continue;
    }
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.round(segLen / stepPx));
    for (let s = 1; s <= steps; s += 1) {
      const u = s / steps;
      out.push(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, 0);
    }
  }
  return out;
}

function douglasPeucker(
  pts: ReadonlyArray<SimplePt>,
  epsilon: number,
): SimplePt[] {
  if (pts.length <= 2) {
    return [...pts];
  }
  const start = pts[0];
  const end = pts[pts.length - 1];
  if (!start || !end) {
    return [...pts];
  }
  let maxDistSq = -1;
  let splitIdx = 0;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const pt = pts[i];
    if (!pt) {
      continue;
    }
    const dSq = distToSegmentSq(pt.x, pt.y, start.x, start.y, end.x, end.y);
    if (dSq > maxDistSq) {
      maxDistSq = dSq;
      splitIdx = i;
    }
  }
  if (maxDistSq > epsilon * epsilon && splitIdx > 0) {
    const left = douglasPeucker(pts.slice(0, splitIdx + 1), epsilon);
    const right = douglasPeucker(pts.slice(splitIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [start, end];
}

function tryDetectArrow(
  pts: ReadonlyArray<SimplePt>,
  perimeter: number,
): DetectedShapePayload | null {
  if (pts.length < 4) {
    return null;
  }
  const start = pts[0];
  if (!start) {
    return null;
  }
  let tipIdx = 0;
  let maxDist = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const p = pts[i];
    if (!p) {
      continue;
    }
    const d = Math.hypot(p.x - start.x, p.y - start.y);
    if (d > maxDist) {
      maxDist = d;
      tipIdx = i;
    }
  }
  if (tipIdx <= 0 || tipIdx >= pts.length - 1 || maxDist < 18) {
    return null;
  }
  const tip = pts[tipIdx];
  if (!tip) {
    return null;
  }
  const shaft = pts.slice(0, tipIdx + 1);
  let maxShaftDevSq = 0;
  for (const p of shaft) {
    const dSq = distToSegmentSq(p.x, p.y, start.x, start.y, tip.x, tip.y);
    if (dSq > maxShaftDevSq) {
      maxShaftDevSq = dSq;
    }
  }
  if (Math.sqrt(maxShaftDevSq) > Math.max(4, maxDist * 0.1)) {
    return null;
  }

  const tail = pts.slice(tipIdx);
  const tailLen = polylineLength(tail);
  if (tailLen < 10 || tailLen > perimeter * 0.7) {
    return null;
  }

  const ux = (tip.x - start.x) / maxDist;
  const uy = (tip.y - start.y) / maxDist;
  const px = -uy;
  const py = ux;

  let bestPosDist = 0;
  let bestPosAngle = 0;
  let bestNegDist = 0;
  let bestNegAngle = 0;

  for (let i = 1; i < tail.length; i += 1) {
    const pt = tail[i];
    if (!pt) {
      continue;
    }
    const vx = pt.x - tip.x;
    const vy = pt.y - tip.y;
    const back = -(vx * ux + vy * uy);
    const lat = vx * px + vy * py;
    const dist = Math.hypot(vx, vy);
    if (back <= 2 || dist < 6) {
      continue;
    }
    const angleDeg = (Math.atan2(Math.abs(lat), back) * 180) / Math.PI;
    if (lat > 2 && dist > bestPosDist) {
      bestPosDist = dist;
      bestPosAngle = angleDeg;
    } else if (lat < -2 && dist > bestNegDist) {
      bestNegDist = dist;
      bestNegAngle = angleDeg;
    }
  }

  if (
    bestPosDist < 6 ||
    bestNegDist < 6 ||
    bestPosDist > maxDist * 0.55 ||
    bestNegDist > maxDist * 0.55
  ) {
    return null;
  }
  if (
    bestPosAngle < 16 ||
    bestPosAngle > 68 ||
    bestNegAngle < 16 ||
    bestNegAngle > 68
  ) {
    return null;
  }

  const wingLen = Math.max(10, Math.min(24, (bestPosDist + bestNegDist) * 0.5));
  const rad = (30 * Math.PI) / 180;
  const backStep = wingLen * Math.cos(rad);
  const sideStep = wingLen * Math.sin(rad);
  const w1: SimplePt = {
    x: tip.x - ux * backStep + px * sideStep,
    y: tip.y - uy * backStep + py * sideStep,
  };
  const w2: SimplePt = {
    x: tip.x - ux * backStep - px * sideStep,
    y: tip.y - uy * backStep - py * sideStep,
  };

  return {
    kind: 'Arrow',
    points: resamplePolylineToTriplets([start, tip, w1, tip, w2]),
  };
}

function tryDetectLine(
  pts: ReadonlyArray<SimplePt>,
  perimeter: number,
): DetectedShapePayload | null {
  if (pts.length < 2) {
    return null;
  }
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (!first || !last) {
    return null;
  }
  const chordLen = Math.hypot(last.x - first.x, last.y - first.y);
  if (chordLen < 14 || chordLen < perimeter * 0.85) {
    return null;
  }
  let maxDevSq = 0;
  for (const pt of pts) {
    const dSq = distToSegmentSq(pt.x, pt.y, first.x, first.y, last.x, last.y);
    if (dSq > maxDevSq) {
      maxDevSq = dSq;
    }
  }
  if (Math.sqrt(maxDevSq) >= chordLen * 0.06) {
    return null;
  }
  return {
    kind: 'Line',
    points: resamplePolylineToTriplets([first, last]),
  };
}

function tryDetectRect(
  pts: ReadonlyArray<SimplePt>,
  perimeter: number,
  bboxW: number,
  bboxH: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): DetectedShapePayload | null {
  if (pts.length < 4 || bboxW < 10 || bboxH < 10) {
    return null;
  }
  const ringBase = pts.slice(0, -1);
  if (ringBase.length < 4) {
    return null;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  let farIdx = 0;
  let farDist = -1;
  for (let i = 0; i < ringBase.length; i += 1) {
    const p = ringBase[i];
    if (!p) {
      continue;
    }
    const d = Math.hypot(p.x - cx, p.y - cy);
    if (d > farDist) {
      farDist = d;
      farIdx = i;
    }
  }
  const rotated: SimplePt[] = [];
  for (let i = 0; i < ringBase.length; i += 1) {
    const item = ringBase[(farIdx + i) % ringBase.length];
    if (item) {
      rotated.push(item);
    }
  }
  if (rotated[0]) {
    rotated.push(rotated[0]);
  }

  let corners: SimplePt[] | null = null;
  for (const factor of [0.03, 0.045, 0.06, 0.075]) {
    const simplified = douglasPeucker(rotated, perimeter * factor);
    if (simplified.length === 5) {
      corners = simplified.slice(0, 4);
      break;
    }
  }
  if (corners?.length !== 4) {
    return null;
  }

  const minSide = perimeter * 0.08;
  for (let i = 0; i < 4; i += 1) {
    const prev = corners[(i + 3) % 4];
    const curr = corners[i];
    const next = corners[(i + 1) % 4];
    if (!prev || !curr || !next) {
      return null;
    }
    const ax = prev.x - curr.x;
    const ay = prev.y - curr.y;
    const bx = next.x - curr.x;
    const by = next.y - curr.y;
    const lenA = Math.hypot(ax, ay);
    const lenB = Math.hypot(bx, by);
    if (lenA < minSide || lenB < minSide || lenA < 6 || lenB < 6) {
      return null;
    }
    const cosAngle = Math.max(
      -1,
      Math.min(1, (ax * bx + ay * by) / (lenA * lenB)),
    );
    const angleDeg = (Math.acos(cosAngle) * 180) / Math.PI;
    if (angleDeg < 70 || angleDeg > 110) {
      return null;
    }
  }

  let maxEdgeDevSq = 0;
  for (const pt of pts) {
    let bestSq = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 4; i += 1) {
      const a = corners[i];
      const b = corners[(i + 1) % 4];
      if (!a || !b) {
        continue;
      }
      const dSq = distToSegmentSq(pt.x, pt.y, a.x, a.y, b.x, b.y);
      if (dSq < bestSq) {
        bestSq = dSq;
      }
    }
    if (bestSq > maxEdgeDevSq) {
      maxEdgeDevSq = bestSq;
    }
  }
  if (Math.sqrt(maxEdgeDevSq) > Math.max(6, Math.min(bboxW, bboxH) * 0.14)) {
    return null;
  }

  const c0 = corners[0];
  const c1 = corners[1];
  const c2 = corners[2];
  const c3 = corners[3];
  if (!c0 || !c1 || !c2 || !c3) {
    return null;
  }
  const edge0Angle = (Math.atan2(c1.y - c0.y, c1.x - c0.x) * 180) / Math.PI;
  const mod90 = Math.abs(((edge0Angle % 90) + 90) % 90);
  const axisAligned = mod90 <= 18 || mod90 >= 72;

  const idealCorners: SimplePt[] = axisAligned
    ? [
        { x: minX, y: minY },
        { x: maxX, y: minY },
        { x: maxX, y: maxY },
        { x: minX, y: maxY },
        { x: minX, y: minY },
      ]
    : [c0, c1, c2, c3, c0];

  return {
    kind: 'Rect',
    points: resamplePolylineToTriplets(idealCorners),
  };
}

function tryDetectEllipse(
  pts: ReadonlyArray<SimplePt>,
): DetectedShapePayload | null {
  if (pts.length < 6) {
    return null;
  }
  let totalLen = 0;
  const cumLen: number[] = [0];
  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1];
    const b = pts[i];
    if (a && b) {
      totalLen += Math.hypot(b.x - a.x, b.y - a.y);
    }
    cumLen.push(totalLen);
  }
  if (totalLen < 24) {
    return null;
  }

  const sampleCount = 64;
  const uniform: SimplePt[] = [];
  let cursor = 0;
  for (let s = 0; s < sampleCount; s += 1) {
    const target = (s / sampleCount) * totalLen;
    while (cursor + 1 < cumLen.length && (cumLen[cursor + 1] ?? 0) < target) {
      cursor += 1;
    }
    const a = pts[cursor];
    const b = pts[Math.min(pts.length - 1, cursor + 1)];
    if (!a || !b) {
      continue;
    }
    const lenA = cumLen[cursor] ?? 0;
    const lenB = cumLen[cursor + 1] ?? lenA;
    const span = Math.max(1e-6, lenB - lenA);
    const u = Math.max(0, Math.min(1, (target - lenA) / span));
    uniform.push({
      x: a.x + (b.x - a.x) * u,
      y: a.y + (b.y - a.y) * u,
    });
  }
  if (uniform.length < 8) {
    return null;
  }

  let meanX = 0;
  let meanY = 0;
  for (const p of uniform) {
    meanX += p.x;
    meanY += p.y;
  }
  meanX /= uniform.length;
  meanY /= uniform.length;

  let cxx = 0;
  let cxy = 0;
  let cyy = 0;
  for (const p of uniform) {
    const dx = p.x - meanX;
    const dy = p.y - meanY;
    cxx += dx * dx;
    cxy += dx * dy;
    cyy += dy * dy;
  }

  let theta = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);

  let minU = Number.POSITIVE_INFINITY;
  let maxU = Number.NEGATIVE_INFINITY;
  let minV = Number.POSITIVE_INFINITY;
  let maxV = Number.NEGATIVE_INFINITY;
  for (const p of pts) {
    const dx = p.x - meanX;
    const dy = p.y - meanY;
    const u = dx * cosT + dy * sinT;
    const v = -dx * sinT + dy * cosT;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  const midU = (minU + maxU) * 0.5;
  const midV = (minV + maxV) * 0.5;
  const cx = meanX + midU * cosT - midV * sinT;
  const cy = meanY + midU * sinT + midV * cosT;
  let rx = (maxU - minU) * 0.5;
  let ry = (maxV - minV) * 0.5;

  if (rx < 6 || ry < 6 || Math.min(rx, ry) / Math.max(rx, ry) < 0.2) {
    return null;
  }

  const meanR = (rx + ry) * 0.5;
  let sumResidual = 0;
  let maxResidual = 0;
  let octants = 0;

  for (const p of pts) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const u = dx * cosT + dy * sinT;
    const v = -dx * sinT + dy * cosT;
    const d = Math.hypot(u / rx, v / ry);
    const err = Math.abs(d - 1) * meanR;
    sumResidual += err;
    if (err > maxResidual) {
      maxResidual = err;
    }
    const oct = Math.floor(
      (((Math.atan2(v, u) + Math.PI) / (Math.PI * 2)) * 8) % 8,
    );
    octants |= 1 << Math.max(0, Math.min(7, oct));
  }

  let octCount = 0;
  for (let b = 0; b < 8; b += 1) {
    if ((octants & (1 << b)) !== 0) {
      octCount += 1;
    }
  }
  if (octCount < 6) {
    return null;
  }

  const meanResidual = sumResidual / pts.length;
  if (meanResidual >= meanR * 0.08 || maxResidual >= meanR * 0.24) {
    return null;
  }

  if (Math.abs(rx - ry) / Math.max(rx, ry) < 0.12) {
    rx = meanR;
    ry = meanR;
    theta = 0;
  } else {
    const deg = (theta * 180) / Math.PI;
    if (Math.abs(deg) < 15) {
      theta = 0;
    }
  }

  const finalCos = Math.cos(theta);
  const finalSin = Math.sin(theta);
  const steps = 48;
  const out: number[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const a = (i / steps) * Math.PI * 2;
    const lu = Math.cos(a) * rx;
    const lv = Math.sin(a) * ry;
    out.push(
      cx + lu * finalCos - lv * finalSin,
      cy + lu * finalSin + lv * finalCos,
      0,
    );
  }
  return {
    kind: 'Ellipse',
    points: out,
  };
}

export function detectShapeFallback(
  points: Float32Array,
  holdMs: number,
): DetectedShapePayload | null {
  if (holdMs < SHAPE_HOLD_THRESHOLD_MS || points.length < 6) {
    return null;
  }
  const raw = extractPoints(points);
  const deduped = dedupeShapePoints(raw);
  if (deduped.length < 2) {
    return null;
  }
  const perimeter = polylineLength(deduped);
  if (perimeter < 12) {
    return null;
  }

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const p of deduped) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const bboxW = maxX - minX;
  const bboxH = maxY - minY;
  const diag = Math.hypot(bboxW, bboxH);
  if (diag < 10) {
    return null;
  }

  const first = deduped[0];
  const last = deduped[deduped.length - 1];
  if (!first || !last) {
    return null;
  }
  const closeDist = Math.hypot(last.x - first.x, last.y - first.y);
  const isClosed =
    deduped.length >= 4 &&
    perimeter >= 24 &&
    closeDist <= Math.max(12, perimeter * 0.14) &&
    closeDist < diag * 0.45;

  if (isClosed) {
    const rect = tryDetectRect(
      deduped,
      perimeter,
      bboxW,
      bboxH,
      minX,
      minY,
      maxX,
      maxY,
    );
    if (rect) {
      return rect;
    }
    return tryDetectEllipse(deduped);
  }

  const arrow = tryDetectArrow(deduped, perimeter);
  if (arrow) {
    return arrow;
  }
  return tryDetectLine(deduped, perimeter);
}

function isShapeKindName(value: unknown): value is ShapeKindName {
  return (
    value === 'Line' ||
    value === 'Arrow' ||
    value === 'Rect' ||
    value === 'Ellipse'
  );
}

export async function detectShape(
  points: Float32Array,
  holdMs: number,
): Promise<DetectedShapePayload | null> {
  if (customAdapter?.detectShape) {
    return customAdapter.detectShape(points, holdMs);
  }
  if (holdMs < SHAPE_HOLD_THRESHOLD_MS || points.length < 6) {
    return null;
  }
  const mod = await ensureWasm();
  if (mod && typeof mod.detect_shape_wasm === 'function') {
    try {
      const raw = mod.detect_shape_wasm(points, holdMs);
      if (!raw || raw === 'null') {
        return null;
      }
      const parsed = JSON.parse(raw) as Partial<DetectedShapePayload> | null;
      if (
        parsed &&
        isShapeKindName(parsed.kind) &&
        Array.isArray(parsed.points)
      ) {
        return {
          kind: parsed.kind,
          points: parsed.points.filter(
            (n): n is number => typeof n === 'number' && Number.isFinite(n),
          ),
        };
      }
      return null;
    } catch {
      return detectShapeFallback(points, holdMs);
    }
  }
  return detectShapeFallback(points, holdMs);
}

export async function outlineStrokes(
  strokes: Float32Array[],
  width: number,
): Promise<string> {
  if (customAdapter?.outlineStrokes) {
    return customAdapter.outlineStrokes(strokes, width);
  }
  await ensureWasm();
  return outlineStrokesWithLoadedWasm(strokes, width);
}

interface SerializedSketchStroke {
  id: string;
  color: number;
  width: number;
  points: number[];
}

export function encodeSketchStrokes(strokes: SketchStrokeData[]): number[] {
  const payload: SerializedSketchStroke[] = strokes.map((s) => ({
    id: s.id,
    color: s.color,
    width: s.width,
    points: s.points,
  }));
  const json = JSON.stringify(payload);
  if (typeof TextEncoder !== 'undefined') {
    return Array.from(new TextEncoder().encode(json));
  }
  const out: number[] = [];
  for (let i = 0; i < json.length; i += 1) {
    out.push(json.charCodeAt(i) & 0xff);
  }
  return out;
}

export async function decodeSketchStrokes(
  bytes: number[],
): Promise<SketchStrokeData[]> {
  if (bytes.length === 0) {
    return [];
  }
  let json = '';
  try {
    if (typeof TextDecoder !== 'undefined') {
      json = new TextDecoder().decode(new Uint8Array(bytes));
    } else {
      json = String.fromCharCode(...bytes);
    }
    const parsed = JSON.parse(json) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    await ensureWasm();
    const out: SketchStrokeData[] = [];
    for (const item of parsed) {
      if (typeof item !== 'object' || item === null) {
        continue;
      }
      const raw = item as Partial<SerializedSketchStroke>;
      const id = typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : '';
      if (id.length === 0 || !Array.isArray(raw.points)) {
        continue;
      }
      const color =
        typeof raw.color === 'number' && Number.isFinite(raw.color)
          ? raw.color
          : 0;
      const width =
        typeof raw.width === 'number' &&
        Number.isFinite(raw.width) &&
        raw.width > 0
          ? raw.width
          : 2.2;
      const points = raw.points.filter(
        (n): n is number => typeof n === 'number' && Number.isFinite(n),
      );
      const svgPath = outlineStrokesWithLoadedWasm(
        [new Float32Array(points)],
        width,
      );
      out.push({
        id,
        color,
        width,
        points,
        svgPath,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function computeStrokesBounds(strokes: readonly SketchStrokeData[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  hasPoints: boolean;
} {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let hasPoints = false;
  for (const stroke of strokes) {
    const pts = stroke.points;
    const count = Math.floor(pts.length / 3);
    for (let i = 0; i < count; i += 1) {
      const x = pts[i * 3] ?? 0;
      const y = pts[i * 3 + 1] ?? 0;
      hasPoints = true;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return { minX, minY, maxX, maxY, hasPoints };
}

export function setInkEngineAdapter(
  adapter: Partial<InkEngineAdapter> | null,
): void {
  customAdapter = adapter;
}

export function resetInkEngine(): void {
  customAdapter = null;
  timingState.lastNormalizeMs = 0;
  timingState.lastOutlineMs = 0;
  timingState.lastOpenBatchMs = 0;
  timingState.lastJoinMs = 0;
  timingState.lastSplitMs = 0;
}

export async function warmupInkEngine(): Promise<void> {
  await ensureWasm();
}

export function recordOpenBatchTiming(ms: number): void {
  timingState.lastOpenBatchMs = ms;
}

export function getInkEngineTiming(): InkEngineTiming {
  return { ...timingState };
}

export const inkEngine: InkEngineAdapter = {
  normalizeLine,
  detectShape,
  outlineStrokes,
  outlineFromEncoded,
  encodeStrokes,
  decodeStrokes,
  hitTestStrokes,
  lassoSelectStrokes,
  joinEncodedWords,
  splitEncodedWord,
};
