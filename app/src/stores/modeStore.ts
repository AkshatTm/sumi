import { create } from 'zustand';

export type InputMode = 'write' | 'draw' | 'erase';
export type EffectivePenMode = 'write' | 'draw' | 'erase' | 'lasso';
export type DevTab = 'pen-test' | 'fixture-recorder';
export type WorkspaceView = 'workspace' | 'p0-spike';
export type RenderBackend = 'webgpu' | 'canvas2d' | 'uninitialized';

export interface GpuAdapterSummary {
  backend: RenderBackend;
  vendor: string;
  architecture: string;
  device: string;
  description: string;
  isNvidia: boolean;
  warningReason: string | null;
}

export interface PointerTelemetry {
  pointerType: string;
  eventType: string;
  buttons: number;
  pressure: number;
  x: number;
  y: number;
  coalescedCount: number;
  predictedCount: number;
  effectiveMode: EffectivePenMode | 'passthrough';
  timestamp: number;
}

export interface ModeState {
  mode: InputMode;
  returnModeFromErase: 'write' | 'draw';
  handMode: boolean;
  lassoActive: boolean;
  fullPage: boolean;
  sidebarOpen: boolean;
  penNotDetectedBanner: boolean;
  gpuWarningBanner: boolean;
  gpuInfo: GpuAdapterSummary;
  perfOverlayOpen: boolean;
  activeDevTab: DevTab;
  workspaceView: WorkspaceView;
  lastPointerEventSummary: PointerTelemetry;
  setMode: (mode: InputMode) => void;
  toggleDrawMode: () => void;
  toggleEraseMode: () => void;
  setHandMode: (handMode: boolean) => void;
  toggleHandMode: () => void;
  setLassoActive: (active: boolean) => void;
  setFullPage: (fullPage: boolean) => void;
  toggleFullPage: () => void;
  setSidebarOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  setPenNotDetectedBanner: (visible: boolean) => void;
  dismissPenNotDetectedBanner: () => void;
  setGpuInfo: (info: GpuAdapterSummary) => void;
  setGpuWarningBanner: (visible: boolean) => void;
  dismissGpuWarningBanner: () => void;
  setPerfOverlayOpen: (open: boolean) => void;
  togglePerfOverlay: () => void;
  setActiveDevTab: (tab: DevTab) => void;
  setWorkspaceView: (view: WorkspaceView) => void;
  toggleWorkspaceView: () => void;
  setLastPointerEventSummary: (summary: PointerTelemetry) => void;
  reset: () => void;
}

export const INITIAL_GPU_INFO: GpuAdapterSummary = {
  backend: 'uninitialized',
  vendor: '',
  architecture: '',
  device: '',
  description: '',
  isNvidia: false,
  warningReason: null,
};

export const INITIAL_POINTER_TELEMETRY: PointerTelemetry = {
  pointerType: 'none',
  eventType: 'none',
  buttons: 0,
  pressure: 0,
  x: 0,
  y: 0,
  coalescedCount: 0,
  predictedCount: 0,
  effectiveMode: 'write',
  timestamp: 0,
};

export const useModeStore = create<ModeState>((set, get) => ({
  mode: 'write',
  returnModeFromErase: 'write',
  handMode: false,
  lassoActive: false,
  fullPage: false,
  sidebarOpen: true,
  penNotDetectedBanner: false,
  gpuWarningBanner: false,
  gpuInfo: INITIAL_GPU_INFO,
  perfOverlayOpen: false,
  activeDevTab: 'pen-test',
  workspaceView: 'workspace',
  lastPointerEventSummary: INITIAL_POINTER_TELEMETRY,
  setMode: (mode) =>
    set({
      mode,
      ...(mode !== 'erase' ? { returnModeFromErase: 'write' as const } : {}),
    }),
  toggleDrawMode: () =>
    set((state) => ({
      mode: state.mode === 'draw' ? 'write' : 'draw',
      returnModeFromErase: 'write',
    })),
  toggleEraseMode: () =>
    set((state) => {
      if (state.mode === 'erase') {
        return {
          mode: state.returnModeFromErase,
          returnModeFromErase: 'write' as const,
        };
      }
      return {
        mode: 'erase' as const,
        returnModeFromErase: state.mode === 'draw' ? 'draw' : 'write',
      };
    }),
  setHandMode: (handMode) =>
    set(
      handMode
        ? {
            handMode,
            mode: 'write' as const,
            returnModeFromErase: 'write' as const,
          }
        : { handMode },
    ),
  toggleHandMode: () => get().setHandMode(!get().handMode),
  setLassoActive: (lassoActive) =>
    set((state) =>
      state.lassoActive === lassoActive ? state : { lassoActive },
    ),
  setFullPage: (fullPage) => set({ fullPage, sidebarOpen: !fullPage }),
  toggleFullPage: () =>
    set((state) => {
      const nextFullPage = !state.fullPage;
      return {
        fullPage: nextFullPage,
        sidebarOpen: !nextFullPage,
      };
    }),
  setSidebarOpen: (sidebarOpen) =>
    set({
      sidebarOpen,
      ...(sidebarOpen ? { fullPage: false } : {}),
    }),
  toggleSidebar: () =>
    set((state) => {
      if (state.fullPage) {
        return { fullPage: false, sidebarOpen: true };
      }
      return { sidebarOpen: !state.sidebarOpen };
    }),
  setPenNotDetectedBanner: (penNotDetectedBanner) =>
    set((state) =>
      state.penNotDetectedBanner === penNotDetectedBanner
        ? state
        : { penNotDetectedBanner },
    ),
  dismissPenNotDetectedBanner: () => set({ penNotDetectedBanner: false }),
  setGpuInfo: (gpuInfo) =>
    set({
      gpuInfo,
      gpuWarningBanner: !gpuInfo.isNvidia && gpuInfo.warningReason !== null,
    }),
  setGpuWarningBanner: (gpuWarningBanner) => set({ gpuWarningBanner }),
  dismissGpuWarningBanner: () => set({ gpuWarningBanner: false }),
  setPerfOverlayOpen: (perfOverlayOpen) => set({ perfOverlayOpen }),
  togglePerfOverlay: () =>
    set((state) => ({ perfOverlayOpen: !state.perfOverlayOpen })),
  setActiveDevTab: (activeDevTab) => set({ activeDevTab }),
  setWorkspaceView: (workspaceView) => set({ workspaceView }),
  toggleWorkspaceView: () =>
    set((state) => ({
      workspaceView:
        state.workspaceView === 'workspace' ? 'p0-spike' : 'workspace',
    })),
  setLastPointerEventSummary: (lastPointerEventSummary) =>
    set({ lastPointerEventSummary }),
  reset: () =>
    set({
      mode: 'write',
      returnModeFromErase: 'write',
      handMode: false,
      lassoActive: false,
      fullPage: false,
      sidebarOpen: true,
      penNotDetectedBanner: false,
      gpuWarningBanner: false,
      gpuInfo: INITIAL_GPU_INFO,
      perfOverlayOpen: false,
      activeDevTab: 'pen-test',
      workspaceView: 'workspace',
      lastPointerEventSummary: INITIAL_POINTER_TELEMETRY,
    }),
}));
