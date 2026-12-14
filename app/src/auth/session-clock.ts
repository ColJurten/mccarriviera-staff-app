import type { StaffSession } from '@mccarriviera/shared';
export const IDLE_MS = 30 * 60_000;
export const KEEPALIVE_MS = 60_000;
// No timer makes a request. Only actual input can renew the server session.
export function createSessionClock(
  session: StaffSession,
  options: {
    refresh: () => Promise<StaffSession>;
    expire: () => void;
    warning: (visible: boolean) => void;
    now?: () => number;
  },
) {
  const now = options.now ?? Date.now;
  let lastActivity = now();
  let lastRequest = now();
  let serverDeadline = Date.parse(session.expiresAt);
  let stopped = false;
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = () => Math.min(lastActivity + IDLE_MS, serverDeadline);
  function check() {
    if (stopped) return false;
    clearTimeout(timer);
    const remaining = deadline() - now();
    if (remaining <= 0) {
      stopped = true;
      options.expire();
      return false;
    }
    options.warning(remaining <= 60_000);
    timer = setTimeout(
      check,
      remaining > 60_000 ? remaining - 60_000 : remaining,
    );
    return true;
  }
  return {
    check,
    activity() {
      if (!check()) return;
      lastActivity = now();
      check();
      if (pending || now() - lastRequest < KEEPALIVE_MS) return;
      lastRequest = now();
      pending = true;
      void options
        .refresh()
        .then((updated) => {
          // A late renewal cannot resurrect an elapsed local/server deadline.
          if (stopped || !check()) return;
          serverDeadline = Date.parse(updated.expiresAt);
          check();
        })
        .catch(() => {
          /* Keep the last confirmed deadline on network failure. */
        })
        .finally(() => {
          pending = false;
        });
    },
    dispose() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
