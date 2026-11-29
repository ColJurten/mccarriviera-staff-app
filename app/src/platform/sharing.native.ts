import type { ShareResult } from './contracts';
export async function shareFiles(_files: File[]): Promise<ShareResult> {
  throw new Error('Native sharing not implemented');
}
