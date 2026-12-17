import { useEffect, useRef, useState } from 'react';
import { useApiEnvironment } from '../api/ApiProvider';
import { ApiError } from '../api/client';
import type { TranslationKey } from '../i18n';
import { useFleet } from './VehicleProvider';

export function vehicleError(error: unknown): TranslationKey {
  if (error instanceof ApiError) {
    if (error.code === 'vehicle_plate_exists') return 'vehicle.duplicate';
    if (error.code === 'vehicle_rented') return 'vehicle.rentedConflict';
    if (error.code === 'vehicle_status_conflict')
      return 'vehicle.statusConflict';
    if (error.status === 404) return 'vehicle.notFound';
  }
  return 'vehicle.failed';
}
// Do not retain form variables or mutation results in a second cache.
export function useVehicleTask(clear: () => void) {
  const { environment } = useApiEnvironment();
  const { online, refresh, disconnected } = useFleet();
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
        setError(vehicleError(failure));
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
