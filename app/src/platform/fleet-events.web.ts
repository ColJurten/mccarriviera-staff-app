import type { ComponentRef } from 'react';
import type { ScrollView } from 'react-native';

export const isConnected = () => navigator.onLine;
export function observeFleetEvents(
  change: (online: boolean) => void,
  refresh: () => void,
) {
  const connection = () => {
    change(navigator.onLine);
    if (navigator.onLine) refresh();
  };
  const foreground = () => {
    if (!document.hidden && navigator.onLine) refresh();
  };
  window.addEventListener('online', connection);
  window.addEventListener('offline', connection);
  window.addEventListener('focus', foreground);
  document.addEventListener('visibilitychange', foreground);
  return () => {
    window.removeEventListener('online', connection);
    window.removeEventListener('offline', connection);
    window.removeEventListener('focus', foreground);
    document.removeEventListener('visibilitychange', foreground);
  };
}
export function observePullRefresh(
  scroll: ComponentRef<typeof ScrollView>,
  refresh: () => void,
) {
  const element = (
    scroll as unknown as { getScrollableNode: () => HTMLElement }
  ).getScrollableNode();
  const overscroll = element.style.overscrollBehaviorY;
  element.style.overscrollBehaviorY = 'contain';
  let start: number | null = null;
  let distance = 0;
  const begin = (event: TouchEvent) => {
    start =
      element.scrollTop <= 0 && event.touches.length === 1
        ? event.touches[0]!.clientY
        : null;
    distance = 0;
  };
  const move = (event: TouchEvent) => {
    if (start !== null && event.touches.length === 1)
      distance = event.touches[0]!.clientY - start;
  };
  const end = () => {
    if (start !== null && distance >= 70 && element.scrollTop <= 0) refresh();
    start = null;
    distance = 0;
  };
  const cancel = () => {
    start = null;
    distance = 0;
  };
  element.addEventListener('touchstart', begin, { passive: true });
  element.addEventListener('touchmove', move, { passive: true });
  element.addEventListener('touchend', end);
  element.addEventListener('touchcancel', cancel);
  return () => {
    element.style.overscrollBehaviorY = overscroll;
    element.removeEventListener('touchstart', begin);
    element.removeEventListener('touchmove', move);
    element.removeEventListener('touchend', end);
    element.removeEventListener('touchcancel', cancel);
  };
}
