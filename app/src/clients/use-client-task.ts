import { useEffect, useRef, useState } from 'react';
import { useApiEnvironment } from '../api/ApiProvider';
import { ApiError } from '../api/client';
import type { TranslationKey } from '../i18n';
import { useClients } from './ClientProvider';

export function clientError(error: unknown): TranslationKey {
  if (error instanceof ApiError) {
    if (error.status === 404) return 'client.notFound';
  }
  return 'client.failed';
}
// Do not retain form variables or mutation results in a second cache.
export function useClientTask(clear: () => void) {
  const { environment } = useApiEnvironment();
  const { online, refresh, disconnected } = useClients();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TranslationKey | null>(null);
  const pending = useRef<AbortController | null>(null);
  const clearRef = useRef(clear);
  useEffect(() => {
    clearRef.current = clear;
  });
  useEffect(() => {
    const dispose = () => {
      pending.current?.abort();
      clearRef.current();
    };
    const unregister = environment.registerDisposer(dispose);
    return () => {
      pending.current?.abort();
      unregister();
    };
  }, [environment]);
  async function run(
    work: (signal: AbortSignal) => Promise<void>,
    failed?: (error: unknown) => void,
  ) {
    if (pending.current || !online) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError(null);
    try {
      await work(controller.signal);
    } catch (failure) {
      if (
        !controller.signal.aborted &&
        !(
          failure instanceof ApiError &&
          ['unauthorized', 'cancelled'].includes(failure.kind)
        )
      ) {
        if (failure instanceof ApiError && failure.kind === 'network')
          disconnected();
        setError(clientError(failure));
        failed?.(failure);
        if (failure instanceof ApiError && failure.status === 409)
          await refresh();
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      if (pending.current === controller) pending.current = null;
    }
  }
  return { run, busy, error, online };
}
