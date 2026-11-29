import { afterEach, expect, test, vi } from 'vitest';
import { appLock } from '../src/platform/app-lock.web';
import { shareFiles } from '../src/platform/sharing.web';
import { openPdf } from '../src/platform/pdf-viewer.web';
import { pickFiles } from '../src/platform/file-picker.web';
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
test('browser lock explicitly reports unsupported', () => {
  expect(appLock.supported).toBe(false);
});
test('sharing reports unsupported and cancellation without leaking errors', async () => {
  vi.stubGlobal('navigator', {});
  await expect(shareFiles([])).resolves.toBe('unsupported');
  vi.stubGlobal('navigator', {
    canShare: () => true,
    share: () => Promise.reject(new DOMException('PRIVATE', 'AbortError')),
  });
  await expect(shareFiles([])).resolves.toBe('cancelled');
});
test('PDF viewer revokes object URLs on explicit and blocked-window cleanup', () => {
  const revoke = vi.fn();
  vi.stubGlobal('URL', {
    createObjectURL: () => 'blob:synthetic',
    revokeObjectURL: revoke,
  });
  const viewer = { closed: false, close: vi.fn(), opener: {} };
  vi.stubGlobal('window', {
    open: () => viewer,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  const handle = openPdf(new Blob());
  expect(viewer.opener).toBeNull();
  handle?.dispose();
  handle?.dispose();
  expect(revoke).toHaveBeenCalledTimes(1);
  expect(viewer.close).toHaveBeenCalledTimes(1);
  vi.stubGlobal('window', { open: () => null });
  expect(openPdf(new Blob())).toBeNull();
  expect(revoke).toHaveBeenCalledTimes(2);
});
test.each(['change', 'cancel'])(
  'file picker resolves %s and removes transient input',
  async (event) => {
    let finish: (() => void) | undefined;
    const remove = vi.fn();
    const selected = new File(['synthetic'], 'example.txt');
    const input = {
      files: event === 'change' ? [selected] : [],
      remove,
      addEventListener: (name: string, handler: () => void) => {
        if (name === event) finish = handler;
      },
      click: () => finish?.(),
    };
    vi.stubGlobal('document', {
      createElement: () => input,
      body: { append: vi.fn() },
    });
    const removeListener = vi.fn();
    vi.stubGlobal('window', {
      addEventListener: vi.fn(),
      removeEventListener: removeListener,
    });
    await expect(pickFiles('text/plain')).resolves.toEqual(input.files);
    expect(remove).toHaveBeenCalledOnce();
    expect(removeListener).toHaveBeenCalledOnce();
  },
);
