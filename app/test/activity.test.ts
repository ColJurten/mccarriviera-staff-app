// @vitest-environment jsdom
import { expect, test, vi } from 'vitest';
import { observeActivity } from '../src/platform/activity.web';
import { copyText } from '../src/platform/clipboard.web';
test('synthetic input never renews; BFCache restoration checks expiry before uncovering and detaches listeners', () => {
  const activity = vi.fn();
  Object.defineProperty(document, 'hidden', {
    value: false,
    configurable: true,
  });
  const resume = vi.fn(() => {
    expect(document.body.style.visibility).toBe('hidden');
  });
  const stop = observeActivity(activity, resume);
  document.dispatchEvent(new Event('input'));
  document.dispatchEvent(new Event('scroll'));
  expect(activity).not.toHaveBeenCalled();
  window.dispatchEvent(new Event('pagehide'));
  expect(document.body.style.visibility).toBe('hidden');
  window.dispatchEvent(new Event('pageshow'));
  expect(document.body.style.visibility).toBe('');
  expect(resume).toHaveBeenCalledOnce();
  stop();
  window.dispatchEvent(new Event('focus'));
  expect(resume).toHaveBeenCalledOnce();
});
test('copy is explicit and reports clipboard refusal without exposing errors', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
  expect(writeText).not.toHaveBeenCalled();
  await expect(copyText('synthetic')).resolves.toBe(true);
  expect(writeText).toHaveBeenCalledOnce();
  writeText.mockRejectedValue(new Error('PRIVATE'));
  await expect(copyText('synthetic')).resolves.toBe(false);
});
