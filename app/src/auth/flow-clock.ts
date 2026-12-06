// The API's pending-flow lifetime. Retries and enrollment never renew it.
export const FLOW_MS = 10 * 60_000;
export function createFlowClock(expire: () => void, now = Date.now) {
  let deadline: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function stop() {
    deadline = null;
    clearTimeout(timer);
  }
  function check() {
    if (deadline === null) return true;
    clearTimeout(timer);
    const remaining = deadline - now();
    if (remaining <= 0) {
      stop();
      expire();
      return false;
    }
    timer = setTimeout(check, remaining);
    return true;
  }
  return {
    // Called only after a successful password response, before enrollment.
    begin(startedAt: number) {
      deadline = startedAt + FLOW_MS;
      return check();
    },
    check,
    stop,
  };
}
