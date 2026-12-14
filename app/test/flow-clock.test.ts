import { afterEach, expect, test, vi } from 'vitest';
import { createFlowClock, FLOW_MS } from '../src/auth/flow-clock';
afterEach(() => vi.useRealTimers());

test('the ten-minute deadline starts at password submission, not its response or retries', async () => {
  vi.useFakeTimers();
  const expire = vi.fn();
  const clock = createFlowClock(expire);
  const startedAt = Date.now();
  await vi.advanceTimersByTimeAsync(15_000);
  clock.begin(startedAt);
  for (let minute = 1; minute <= 9; minute++) {
    await vi.advanceTimersByTimeAsync(60_000);
    expect(clock.check()).toBe(true);
  }
  await vi.advanceTimersByTimeAsync(45_000 - 1);
  expect(expire).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(expire).toHaveBeenCalledOnce();
  clock.check();
  expect(expire).toHaveBeenCalledOnce();
});
test('resume notices elapsed time even when timers were suspended; a replacement has its own deadline', () => {
  vi.useFakeTimers();
  const expire = vi.fn();
  const clock = createFlowClock(expire);
  clock.begin(Date.now());
  vi.setSystemTime(Date.now() + FLOW_MS);
  expect(clock.check()).toBe(false);
  expect(expire).toHaveBeenCalledOnce();
  expect(clock.begin(Date.now())).toBe(true);
  clock.stop();
});
test('an already-expired password response cannot start enrollment, and disposal stops timers', async () => {
  vi.useFakeTimers();
  const expire = vi.fn();
  const clock = createFlowClock(expire);
  expect(clock.begin(Date.now() - FLOW_MS)).toBe(false);
  expect(expire).toHaveBeenCalledOnce();
  clock.begin(Date.now());
  clock.stop();
  await vi.advanceTimersByTimeAsync(FLOW_MS);
  expect(expire).toHaveBeenCalledOnce();
});
