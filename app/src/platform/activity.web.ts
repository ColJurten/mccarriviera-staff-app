import { flushSync } from 'react-dom';

// Capture catches input and non-bubbling scrolls inside long forms.
export function observeActivity(activity: () => void, resume: () => void) {
  const input = (event: Event) => {
    if (event.isTrusted && !document.hidden) activity();
  };
  let covered = false;
  const visibility = document.body.style.visibility;
  const cover = () => {
    covered = true;
    document.body.style.visibility = 'hidden';
  };
  const reveal = () => {
    if (document.hidden) return;
    // Commit expiry cleanup before revealing a page restored from BFCache/sleep.
    flushSync(resume);
    if (covered) {
      document.body.style.visibility = visibility;
      covered = false;
    }
  };
  const events = ['keydown', 'pointerdown', 'touchstart', 'scroll', 'input'];
  for (const event of events)
    document.addEventListener(event, input, { capture: true, passive: true });
  document.addEventListener('visibilitychange', reveal);
  window.addEventListener('focus', reveal);
  window.addEventListener('pageshow', reveal);
  window.addEventListener('pagehide', cover);
  return () => {
    for (const event of events)
      document.removeEventListener(event, input, true);
    document.removeEventListener('visibilitychange', reveal);
    window.removeEventListener('focus', reveal);
    window.removeEventListener('pageshow', reveal);
    window.removeEventListener('pagehide', cover);
    if (covered) document.body.style.visibility = visibility;
  };
}
