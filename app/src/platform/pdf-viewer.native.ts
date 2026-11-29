import type { DisposableViewer } from './contracts';
export function openPdf(_pdf: Blob): DisposableViewer | null {
  throw new Error('Native PDF viewer not implemented');
}
