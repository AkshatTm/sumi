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

export type NodeKind = 'notebook' | 'section' | 'page';

export interface PageSummary {
  id: string;
  sectionId: string;
  title: string;
  sortKey: string;
  template: string | null;
  rev: number;
  createdAt: number;
  updatedAt: number;
}

export interface SectionNode {
  id: string;
  notebookId: string;
  name: string;
  sortKey: string;
  createdAt: number;
  updatedAt: number;
  pages: PageSummary[];
}

export interface NotebookNode {
  id: string;
  name: string;
  sortKey: string;
  defaultCodeLang: string;
  ruleSpacing: number;
  createdAt: number;
  updatedAt: number;
  sections: SectionNode[];
}

export interface TrashedPageSummary {
  id: string;
  sectionId: string;
  title: string;
  deletedAt: number;
  updatedAt: number;
}

export interface TrashedPage {
  id: string;
  title: string;
  notebookName: string;
  sectionName: string;
  deletedAt: number;
  daysLeft: number;
}

export interface TreeResponse {
  notebooks: NotebookNode[];
  trash: TrashedPageSummary[];
}

export interface InkWordRecord {
  id: string;
  pageId: string;
  sizeLevel: number;
  color: number;
  width: number;
  height: number;
  baseline: number;
  strokes: number[];
  rawStrokes: number[];
  recognizedText: string | null;
}

export interface SketchRecord {
  id: string;
  pageId: string;
  anchorBlock: string;
  heightLines: number;
  strokes: number[];
}

export interface HeadingRecord {
  blockId: string;
  level: number;
  text: string | null;
  position: number;
}

export interface PageData {
  id: string;
  sectionId: string;
  title: string;
  sortKey: string;
  template: string | null;
  docJson: string;
  rev: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  inkWords: InkWordRecord[];
  sketches: SketchRecord[];
}

export interface SavePagePayload {
  id: string;
  baseRev: number;
  title?: string | undefined;
  docJson: string;
  inkUpserts: InkWordRecord[];
  inkDeletes: string[];
  sketchUpserts: SketchRecord[];
  sketchDeletes: string[];
  headings: HeadingRecord[];
}

export interface PageVersionSummary {
  id: number;
  pageId: string;
  rev: number;
  label: string | null;
  createdAt: number;
}

export interface PageVersionSnapshot {
  id: number;
  pageId: string;
  rev: number;
  label: string | null;
  createdAt: number;
  title: string;
  docJson: string;
  inkWordCount: number;
  sketchCount: number;
}

export interface DbStatus {
  dbPath: string;
  integrityOk: boolean;
  lastBackupPath: string | null;
  lastBackupAt: number | null;
  backupCount: number;
}

export interface TemplateRecord {
  id: string;
  name: string;
  docJson: string;
}

export interface CalibrationData {
  xHeight: number;
  slantDeg: number;
  wordGap: number;
  samples: number;
}

export interface LayoutParamsInput {
  ruleSpacing: number;
  level: SizeLevelName;
  strokeWidth: number;
  slantCorrection: boolean;
}

export interface NormalizedWordPayload {
  width: number;
  height: number;
  baseline: number;
  svgPath: string;
  strokesBytes: number[];
  rawStrokesBytes: number[];
}

export type NormalizeLinePayload =
  | {
      kind: 'words';
      words: NormalizedWordPayload[];
      updatedCalibration: CalibrationData;
    }
  | {
      kind: 'scratchOut';
      hitRect: {
        x: number;
        y: number;
        w: number;
        h: number;
      };
    }
  | {
      kind: 'empty';
    };

export type ShapeKindName = 'Line' | 'Arrow' | 'Rect' | 'Ellipse';

export interface DetectedShapePayload {
  kind: ShapeKindName;
  points: number[];
}

export type SearchMatchField = 'title' | 'body' | 'code' | 'ink' | 'callout';

export interface SearchHit {
  pageId: string;
  title: string;
  notebookName: string;
  sectionName: string;
  snippet: string;
  blockId: string | null;
  matchedField: SearchMatchField;
}

export interface BacklinkSummary {
  pageId: string;
  title: string;
  notebookName: string;
  sectionName: string;
}

export interface RecognitionStatus {
  available: boolean;
  pendingCount: number;
  message: string | null;
}

export interface NotebookFonts {
  fontFamily: string;
  codeFont: string;
}

export interface PageMeta {
  pageId: string;
  starred: boolean;
  zoom: number | null;
}

export interface ImagePayload {
  mime: string;
  width: number;
  height: number;
  dataBase64: string;
}
