import type { DisposableViewer } from './contracts';
// Caller fetches private bytes with no-store. The URL is revoked on dispose.
export function openPdf(pdf: Blob): DisposableViewer | null {
  const url = URL.createObjectURL(pdf);
  const viewer = window.open(url, '_blank');
  if (!viewer) {
    URL.revokeObjectURL(url);
    return null;
  }
  viewer.opener = null;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearInterval(timer);
    window.removeEventListener('pagehide', dispose);
    URL.revokeObjectURL(url);
    viewer.close();
  };
  const timer = setInterval(() => {
    if (viewer.closed) dispose();
  }, 500);
  window.addEventListener('pagehide', dispose, { once: true });
  return { dispose };
}
