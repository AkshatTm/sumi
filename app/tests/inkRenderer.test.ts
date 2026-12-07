import { act, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { InkRenderer } from '../src/gpu/inkRenderer';
import { useModeStore } from '../src/stores/modeStore';
import {
  createSyntheticPointerEvent,
  dispatchPointerWithCompatClick,
} from './helpers/pointerEvents';

describe('InkRenderer', () => {
  const originalGpu = Object.getOwnPropertyDescriptor(navigator, 'gpu');

  beforeEach(() => {
    useModeStore.getState().reset();
  });

  afterEach(() => {
    if (originalGpu) {
      Object.defineProperty(navigator, 'gpu', originalGpu);
    } else {
      Reflect.deleteProperty(navigator, 'gpu');
    }
    vi.restoreAllMocks();
  });

  it('falls back cleanly to Canvas 2D when navigator.gpu is unavailable', async () => {
    Reflect.deleteProperty(navigator, 'gpu');
    const canvas = document.createElement('canvas');
    const renderer = new InkRenderer(canvas);
    const info = await renderer.init();

    expect(info.backend).toBe('canvas2d');
    expect(info.isNvidia).toBe(false);
    expect(info.warningReason).not.toBeNull();

    renderer.beginStroke(10, 20, 0);
    renderer.appendPoint(40, 35, 16);
    renderer.setPredictedPoints([{ x: 50, y: 40 }]);
    renderer.endStroke();

    expect(renderer.getStats().strokeCount).toBe(1);
    expect(renderer.getStats().liveVertexCount).toBeGreaterThan(0);

    expect(renderer.eraseAt(25, 27, 12)).toBe(true);
    expect(renderer.getStats().strokeCount).toBe(0);

    renderer.beginStroke(5, 5, 0);
    renderer.appendPoint(20, 20, 10);
    renderer.endStroke();
    expect(renderer.undoLastStroke()).toBe(true);
    expect(renderer.getStats().strokeCount).toBe(0);

    renderer.destroy();
  });

  it('configures WebGPU with high-performance adapter, premultiplied alpha, and NVIDIA detection', async () => {
    const configure = vi.fn();
    let resolveLost: (info: GPUDeviceLostInfo) => void = () => {};
    const lostPromise = new Promise<GPUDeviceLostInfo>((resolve) => {
      resolveLost = resolve;
    });

    const mockDevice = {
      lost: lostPromise,
      createShaderModule: vi.fn(() => ({})),
      createBindGroupLayout: vi.fn(() => ({})),
      createPipelineLayout: vi.fn(() => ({})),
      createRenderPipeline: vi.fn(() => ({})),
      createBuffer: vi.fn(() => ({ destroy: vi.fn() })),
      createBindGroup: vi.fn(() => ({})),
      createCommandEncoder: vi.fn(() => ({
        beginRenderPass: vi.fn(() => ({
          setPipeline: vi.fn(),
          setBindGroup: vi.fn(),
          setVertexBuffer: vi.fn(),
          draw: vi.fn(),
          end: vi.fn(),
        })),
        finish: vi.fn(() => ({})),
      })),
      queue: {
        writeBuffer: vi.fn(),
        submit: vi.fn(),
      },
      destroy: vi.fn(),
    } as unknown as GPUDevice;

    const requestAdapter = vi.fn(async () => ({
      info: {
        vendor: 'nvidia',
        architecture: 'ampere',
        device: 'NVIDIA GeForce RTX 3050 Laptop GPU',
        description: 'NVIDIA Corporation',
      },
      requestDevice: async () => mockDevice,
    }));

    Object.defineProperty(navigator, 'gpu', {
      value: {
        requestAdapter,
        getPreferredCanvasFormat: () => 'bgra8unorm',
      },
      configurable: true,
    });

    const canvas = document.createElement('canvas');
    const getContextSpy = vi.spyOn(canvas, 'getContext').mockImplementation(((
      kind: string,
    ) => {
      if (kind === 'webgpu') {
        return {
          configure,
          getCurrentTexture: () => ({ createView: () => ({}) }),
        } as unknown as GPUCanvasContext;
      }
      return null;
    }) as HTMLCanvasElement['getContext']);

    const onGpuInfo = vi.fn();
    const renderer = new InkRenderer(canvas, { onGpuInfo });
    const summary = await renderer.init();

    expect(requestAdapter).toHaveBeenCalledWith({
      powerPreference: 'high-performance',
    });
    expect(configure).toHaveBeenCalledWith({
      device: mockDevice,
      format: 'bgra8unorm',
      alphaMode: 'premultiplied',
    });
    expect(summary.backend).toBe('webgpu');
    expect(summary.isNvidia).toBe(true);
    expect(summary.warningReason).toBeNull();

    resolveLost({
      reason: 'destroyed',
      message: 'simulated loss',
    } as GPUDeviceLostInfo);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onGpuInfo).toHaveBeenLastCalledWith(
      expect.objectContaining({
        backend: 'canvas2d',
        isNvidia: false,
      }),
    );

    getContextSpy.mockRestore();
    renderer.destroy();
  });

  it('flags non-NVIDIA WebGPU adapter with warningReason', async () => {
    const mockDevice = {
      lost: new Promise(() => {}),
      createShaderModule: vi.fn(() => ({})),
      createBindGroupLayout: vi.fn(() => ({})),
      createPipelineLayout: vi.fn(() => ({})),
      createRenderPipeline: vi.fn(() => ({})),
      createBuffer: vi.fn(() => ({ destroy: vi.fn() })),
      createBindGroup: vi.fn(() => ({})),
      destroy: vi.fn(),
      queue: { writeBuffer: vi.fn(), submit: vi.fn() },
    } as unknown as GPUDevice;

    Object.defineProperty(navigator, 'gpu', {
      value: {
        requestAdapter: async () => ({
          info: {
            vendor: 'intel',
            architecture: 'gen12',
            device: 'Intel UHD Graphics',
            description: 'Integrated GPU',
          },
          requestDevice: async () => mockDevice,
        }),
        getPreferredCanvasFormat: () => 'bgra8unorm',
      },
      configurable: true,
    });

    const canvas = document.createElement('canvas');
    vi.spyOn(canvas, 'getContext').mockImplementation(((kind: string) => {
      if (kind === 'webgpu') {
        return {
          configure: vi.fn(),
          getCurrentTexture: () => ({ createView: () => ({}) }),
        } as unknown as GPUCanvasContext;
      }
      return null;
    }) as HTMLCanvasElement['getContext']);

    const renderer = new InkRenderer(canvas);
    const summary = await renderer.init();

    expect(summary.backend).toBe('webgpu');
    expect(summary.isNvidia).toBe(false);
    expect(summary.warningReason).toContain('not NVIDIA');

    renderer.destroy();
  });
});

describe('PenTestPage integration', () => {
  beforeEach(() => {
    useModeStore.getState().reset();
  });

  it('enforces IN-01 on UI targets, IN-06 banner on mouse in strip, and IN-07 hover dot transform', async () => {
    await act(async () => {
      render(createElement(App));
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('dev-p0-spike-toggle'));
    });

    const counterBtn = screen.getByTestId('in01-counter-btn');
    const textInput = screen.getByTestId('in01-text-input');
    const canvas = screen.getByTestId('pen-test-canvas');
    const hoverDot = screen.getByTestId('pen-hover-dot');

    act(() => {
      dispatchPointerWithCompatClick(
        counterBtn,
        createSyntheticPointerEvent('pointerdown', {
          pointerType: 'pen',
          buttons: 1,
          pressure: 0.7,
        }),
      );
    });
    expect(counterBtn.textContent).toContain('0');

    act(() => {
      dispatchPointerWithCompatClick(
        textInput,
        createSyntheticPointerEvent('pointerdown', {
          pointerType: 'pen',
          buttons: 1,
          pressure: 0.7,
        }),
      );
    });
    expect(document.activeElement).not.toBe(textInput);

    fireEvent.click(counterBtn);
    expect(counterBtn.textContent).toContain('1');

    act(() => {
      canvas.dispatchEvent(
        createSyntheticPointerEvent('pointermove', {
          pointerType: 'pen',
          buttons: 0,
          clientX: 120,
          clientY: 60,
        }),
      );
    });
    expect(hoverDot.style.opacity).toBe('0.6');
    expect(hoverDot.style.transform).toContain('translate3d(');

    act(() => {
      canvas.dispatchEvent(
        createSyntheticPointerEvent('pointerdown', {
          pointerType: 'mouse',
          buttons: 1,
          clientX: 50,
          clientY: 50,
        }),
      );
    });
    expect(screen.getByTestId('pen-not-detected-banner')).toBeTruthy();

    fireEvent.click(
      screen
        .getByTestId('pen-not-detected-banner')
        .querySelector('button') as HTMLButtonElement,
    );
    expect(screen.queryByTestId('pen-not-detected-banner')).toBeNull();
  });
});
