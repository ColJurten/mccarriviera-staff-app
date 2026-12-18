import type { ComponentRef } from 'react';
import { AppState, type ScrollView } from 'react-native';
// Native connectivity integration follows in P7; failed requests still show retry feedback.
export const isConnected = () => true;
export function observeFleetEvents(
  _change: (online: boolean) => void,
  refresh: () => void,
) {
  const subscription = AppState.addEventListener('change', (state) => {
    if (state === 'active') refresh();
  });
  return () => subscription.remove();
}
export function observePullRefresh(
  _scroll: ComponentRef<typeof ScrollView>,
  _refresh: () => void,
) {
  return () => {};
}
