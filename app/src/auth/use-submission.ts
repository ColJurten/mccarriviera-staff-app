import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client';
import type { TranslationKey } from '../i18n';

// Auth submissions deliberately bypass the mutation cache: it retains variables/results.
export function useSubmission() {
  const locked = useRef(false);
  const live = useRef(true);
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TranslationKey | null>(null);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      pending.current?.abort();
    };
  }, []);
  async function submit(work: (signal: AbortSignal) => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError(null);
    const request = new AbortController();
    pending.current = request;
    try {
      await work(request.signal);
    } catch (failure) {
      if (
        live.current &&
        !request.signal.aborted &&
        !(
          failure instanceof ApiError &&
          (failure.kind === 'cancelled' ||
            (failure.kind === 'unauthorized' &&
              failure.unauthorizedContext === 'session'))
        )
      )
        setError(
          failure instanceof ApiError && failure.kind === 'rate-limited'
            ? 'auth.rateLimited'
            : failure instanceof ApiError && failure.kind === 'unauthorized'
              ? 'auth.invalid'
              : 'auth.failed',
        );
    } finally {
      locked.current = false;
      pending.current = null;
      if (live.current) setBusy(false);
    }
  }
  return { busy, error, submit };
}
