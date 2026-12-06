// Native session/activity policy belongs to P7.
export function observeActivity(_activity: () => void, _resume: () => void) {
  return () => {};
}
