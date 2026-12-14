import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createSessionClock, IDLE_MS } from '../src/auth/session-clock';
const session = (deadline = Date.now() + IDLE_MS) => ({
  staffId: '123e4567-e89b-42d3-a456-426614174000',
  displayName: 'Agent fictif',
  mode: 'web' as const,
  expiresAt: new Date(deadline).toISOString(),
});
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
});
afterEach(() => vi.useRealTimers());
function setup(refresh = vi.fn(async () => session())) {
  const expire = vi.fn();
  const warning = vi.fn();
  const clock = createSessionClock(session(), { refresh, expire, warning });
  clock.check();
  return { clock, refresh, expire, warning };
}
test('idle timers warn at 29 minutes, clear at 30, and make no background requests', async () => {
  const { refresh, expire, warning } = setup();
  await vi.advanceTimersByTimeAsync(29 * 60_000);
  expect(warning).toHaveBeenLastCalledWith(true);
  expect(expire).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(expire).toHaveBeenCalledOnce();
  expect(refresh).not.toHaveBeenCalled();
});
test('typing/tapping/scrolling renew at most once per minute and clear the warning', async () => {
  const { clock, refresh, warning, expire } = setup();
  for (let minute = 0; minute < 35; minute++) {
    await vi.advanceTimersByTimeAsync(60_000);
    for (let input = 0; input < 10; input++) clock.activity();
    await Promise.resolve();
  }
  expect(refresh).toHaveBeenCalledTimes(35);
  expect(expire).not.toHaveBeenCalled();
  expect(warning).toHaveBeenLastCalledWith(false);
  clock.dispose();
});
test('honors the server absolute cap even under continuous use', async () => {
  const cap = Date.now() + 12 * 60 * 60_000;
  const { clock, expire } = setup(
    vi.fn(async () => session(Math.min(Date.now() + IDLE_MS, cap))),
  );
  for (let minute = 0; minute < 720; minute++) {
    await vi.advanceTimersByTimeAsync(60_000);
    clock.activity();
    await Promise.resolve();
  }
  expect(expire).toHaveBeenCalledOnce();
});
test('network failure cannot extend the confirmed deadline and late replies cannot revive expiry', async () => {
  let finish!: (value: ReturnType<typeof session>) => void;
  const { clock, expire } = setup(
    vi.fn(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    ),
  );
  await vi.advanceTimersByTimeAsync(60_000);
  clock.activity();
  await vi.advanceTimersByTimeAsync(IDLE_MS);
  finish(session());
  await Promise.resolve();
  expect(expire).toHaveBeenCalledOnce();
  const other = setup(
    vi.fn(async () => {
      throw new Error('offline');
    }),
  );
  await vi.advanceTimersByTimeAsync(60_000);
  other.clock.activity();
  await Promise.resolve();
  await vi.advanceTimersByTimeAsync(IDLE_MS);
  expect(other.expire).toHaveBeenCalledOnce();
});
test('resume and input check elapsed time before renewing after sleep; dispose stops timers', () => {
  const { clock, expire, refresh } = setup();
  vi.setSystemTime(Date.now() + IDLE_MS + 1);
  clock.activity();
  clock.check();
  expect(expire).toHaveBeenCalledOnce();
  expect(refresh).not.toHaveBeenCalled();
  const other = setup();
  other.clock.dispose();
  vi.advanceTimersByTime(IDLE_MS);
  expect(other.expire).not.toHaveBeenCalled();
});
