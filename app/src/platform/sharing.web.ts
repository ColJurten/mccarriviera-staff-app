import type { ShareResult } from './contracts';
export async function shareFiles(files: File[]): Promise<ShareResult> {
  if (!navigator.share || !navigator.canShare?.({ files }))
    return 'unsupported';
  try {
    await navigator.share({ files });
    return 'shared';
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError')
      return 'cancelled';
    return 'unsupported';
  }
}
