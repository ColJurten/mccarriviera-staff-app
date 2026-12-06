import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client';
import type { TranslationKey } from '../i18n';

// Auth submissions deliberately bypass the mutation cache: it retains variables/results.
export function useSubmission() {
  const locked = useRef(false);
  const live = useRef(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TranslationKey | null>(null);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  async function submit(work: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (failure) {
      if (
        live.current &&
        !(
          failure instanceof ApiError &&
          ['unauthorized', 'cancelled'].includes(failure.kind)
        )
      )
        setError(
          failure instanceof ApiError && failure.kind === 'rate-limited'
            ? 'auth.rateLimited'
            : 'auth.failed',
        );
    } finally {
      locked.current = false;
      if (live.current) setBusy(false);
    }
  }
  return { busy, error, submit };
}
