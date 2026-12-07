export type SizeLevelName = 'Small' | 'Body' | 'SubHeading' | 'Heading';

export interface FixtureLine {
  id: string;
  text: string;
  level: SizeLevelName;
  strokes: [number, number, number][][];
}

export interface RuntimeInfo {
  appName: string;
  version: string;
  debug: boolean;
}

export interface WasmDecodedStrokes {
  points(): Float32Array;
  offsets(): Uint32Array;
  free(): void;
}
