export function pickFiles(accept: string, multiple = false): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.hidden = true;
    let settled = false;
    let focusTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(focusTimer);
      window.removeEventListener('focus', onFocus);
      const files = Array.from(input.files ?? []);
      input.remove();
      resolve(files);
    };
    // Fallback for browsers without the input cancel event.
    const onFocus = () => {
      focusTimer = setTimeout(finish, 300);
    };
    input.addEventListener('change', finish, { once: true });
    input.addEventListener('cancel', finish, { once: true });
    window.addEventListener('focus', onFocus);
    document.body.append(input);
    input.click();
  });
}
