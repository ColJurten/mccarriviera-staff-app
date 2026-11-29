// @vitest-environment jsdom
import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Camera } from '../src/platform/camera.web';
import { SignaturePad } from '../src/platform/signature-pad.web';
import type { CameraHandle, SignatureHandle } from '../src/platform/contracts';

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test.each(['denied', 'unsupported'])(
  'camera reports %s safely',
  async (kind) => {
    const onFailure = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value:
        kind === 'unsupported'
          ? undefined
          : {
              getUserMedia: () =>
                Promise.reject(new DOMException('PRIVATE', 'NotAllowedError')),
            },
    });
    await act(async () =>
      root.render(
        createElement(Camera, { label: 'Caméra fictive', onFailure }),
      ),
    );
    expect(onFailure).toHaveBeenCalledWith(kind);
    expect(container.textContent).not.toContain('PRIVATE');
  },
);
test('camera requests rear video only, captures in memory and stops tracks on unmount', async () => {
  const stop = vi.fn();
  const stream = { getTracks: () => [{ stop }] };
  const getUserMedia = vi.fn().mockResolvedValue(stream);
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage,
  } as never);
  const image = new Blob(['synthetic'], { type: 'image/jpeg' });
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
    (callback) => callback(image),
  );
  const ref = createRef<CameraHandle>();
  await act(async () =>
    root.render(
      createElement(Camera, {
        ref,
        label: 'Caméra fictive',
        onFailure: vi.fn(),
      }),
    ),
  );
  const video = container.querySelector('video')!;
  Object.defineProperties(video, {
    videoWidth: { value: 640 },
    videoHeight: { value: 480 },
  });
  expect(getUserMedia).toHaveBeenCalledWith({
    video: { facingMode: { ideal: 'environment' } },
    audio: false,
  });
  await expect(ref.current!.capture()).resolves.toBe(image);
  expect(drawImage).toHaveBeenCalledWith(video, 0, 0);
  await act(async () => root.render(null));
  expect(stop).toHaveBeenCalledOnce();
  expect(video.srcObject).toBeNull();
});
test('camera releases a late permission response after unmount', async () => {
  let resolve!: (stream: unknown) => void;
  const stop = vi.fn();
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: () =>
        new Promise((done) => {
          resolve = done;
        }),
    },
  });
  await act(async () =>
    root.render(
      createElement(Camera, { label: 'Caméra fictive', onFailure: vi.fn() }),
    ),
  );
  await act(async () => root.render(null));
  await act(async () => resolve({ getTracks: () => [{ stop }] }));
  expect(stop).toHaveBeenCalledOnce();
});

test('camera keeps its active stream when the failure callback changes', async () => {
  const stop = vi.fn();
  const getUserMedia = vi
    .fn()
    .mockResolvedValue({ getTracks: () => [{ stop }] });
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  await act(async () =>
    root.render(
      createElement(Camera, { label: 'Caméra fictive', onFailure: vi.fn() }),
    ),
  );
  await act(async () =>
    root.render(
      createElement(Camera, { label: 'Caméra fictive', onFailure: vi.fn() }),
    ),
  );
  expect(getUserMedia).toHaveBeenCalledOnce();
  expect(stop).not.toHaveBeenCalled();
  await act(async () => root.render(null));
  expect(stop).toHaveBeenCalledOnce();
});

test('camera uses the latest failure callback for a pending permission request', async () => {
  let reject!: (error: unknown) => void;
  const getUserMedia = vi.fn().mockImplementation(
    () =>
      new Promise((_resolve, refuse) => {
        reject = refuse;
      }),
  );
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });
  const first = vi.fn();
  const latest = vi.fn();
  await act(async () =>
    root.render(
      createElement(Camera, { label: 'Caméra fictive', onFailure: first }),
    ),
  );
  await act(async () =>
    root.render(
      createElement(Camera, { label: 'Caméra fictive', onFailure: latest }),
    ),
  );
  await act(async () => reject(new DOMException('PRIVATE', 'NotAllowedError')));
  expect(getUserMedia).toHaveBeenCalledOnce();
  expect(first).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledWith('denied');
});

test('signature keeps normalized points through resize, captures a PNG, clears and disconnects', async () => {
  let resize!: () => void;
  const disconnect = vi.fn();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  const context = {
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    context as never,
  );
  const image = new Blob(['synthetic'], { type: 'image/png' });
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
    (callback) => callback(image),
  );
  const box = { left: 0, top: 0, width: 200, height: 100 };
  vi.spyOn(
    HTMLCanvasElement.prototype,
    'getBoundingClientRect',
  ).mockImplementation(() => box as DOMRect);
  const ref = createRef<SignatureHandle>();
  await act(async () =>
    root.render(
      createElement(SignaturePad, { ref, label: 'Signature fictive' }),
    ),
  );
  const element = container.querySelector('canvas')!;
  element.setPointerCapture = vi.fn();
  element.releasePointerCapture = vi.fn();
  const pointer = async (type: string, x: number, y: number) =>
    act(async () => {
      element.dispatchEvent(
        Object.assign(new Event(type, { bubbles: true }), {
          pointerId: 1,
          pointerType: 'touch',
          clientX: x,
          clientY: y,
        }),
      );
    });
  await expect(ref.current!.capture()).resolves.toBeNull();
  await pointer('pointerdown', 20, 20);
  await expect(ref.current!.capture()).resolves.toBeNull();
  await pointer('pointermove', 100, 50);
  await pointer('pointerup', 100, 50);
  box.width = 400;
  resize();
  await expect(ref.current!.capture()).resolves.toEqual({
    image,
    strokes: [
      [
        { x: 0.1, y: 0.2 },
        { x: 0.5, y: 0.5 },
      ],
    ],
  });
  ref.current!.clear();
  await expect(ref.current!.capture()).resolves.toBeNull();
  await act(async () => root.render(null));
  expect(disconnect).toHaveBeenCalledOnce();
});
