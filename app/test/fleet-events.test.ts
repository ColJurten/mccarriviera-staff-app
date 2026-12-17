// @vitest-environment jsdom
import type { ComponentRef } from 'react';
import type { ScrollView } from 'react-native';
import { afterEach, expect, test, vi } from 'vitest';
import {
  isConnected,
  observeFleetEvents,
  observePullRefresh,
} from '../src/platform/fleet-events.web';
afterEach(() => vi.restoreAllMocks());
test('foreground and connection listeners refresh only visible connected views and unsubscribe', () => {
  let online = false;
  let hidden = true;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  const change = vi.fn();
  const refresh = vi.fn();
  const stop = observeFleetEvents(change, refresh);
  expect(isConnected()).toBe(false);
  window.dispatchEvent(new Event('offline'));
  expect(change).toHaveBeenLastCalledWith(false);
  window.dispatchEvent(new Event('focus'));
  expect(refresh).not.toHaveBeenCalled();
  online = true;
  window.dispatchEvent(new Event('online'));
  expect(refresh).toHaveBeenCalledTimes(1);
  document.dispatchEvent(new Event('visibilitychange'));
  expect(refresh).toHaveBeenCalledTimes(1);
  hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  expect(refresh).toHaveBeenCalledTimes(2);
  stop();
  window.dispatchEvent(new Event('focus'));
  expect(refresh).toHaveBeenCalledTimes(2);
});
test('pull refresh requires a completed long pull from the top; cancellation, short pulls and disposal do not refresh', () => {
  const element = document.createElement('div');
  element.style.overscrollBehaviorY = 'auto';
  const refresh = vi.fn();
  const stop = observePullRefresh(
    { getScrollableNode: () => element } as unknown as ComponentRef<
      typeof ScrollView
    >,
    refresh,
  );
  const touch = (type: string, y: number) => {
    const event = new Event(type);
    Object.defineProperty(event, 'touches', { value: [{ clientY: y }] });
    element.dispatchEvent(event);
  };
  element.scrollTop = 20;
  touch('touchstart', 10);
  touch('touchmove', 100);
  touch('touchend', 100);
  expect(refresh).not.toHaveBeenCalled();
  element.scrollTop = 0;
  touch('touchstart', 10);
  touch('touchmove', 50);
  touch('touchend', 50);
  expect(refresh).not.toHaveBeenCalled();
  touch('touchstart', 10);
  touch('touchmove', 100);
  touch('touchcancel', 100);
  touch('touchend', 100);
  expect(refresh).not.toHaveBeenCalled();
  touch('touchstart', 10);
  touch('touchmove', 100);
  touch('touchend', 100);
  expect(refresh).toHaveBeenCalledOnce();
  expect(element.style.overscrollBehaviorY).toBe('contain');
  stop();
  expect(element.style.overscrollBehaviorY).toBe('auto');
  touch('touchstart', 10);
  touch('touchmove', 100);
  touch('touchend', 100);
  expect(refresh).toHaveBeenCalledOnce();
});
