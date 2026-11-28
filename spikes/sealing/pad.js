/* global document, window, ResizeObserver, fetch */
const canvas = document.querySelector('#pad');
const context = canvas.getContext('2d');
const confirm = document.querySelector('#confirm');
const clear = document.querySelector('#clear');
const status = document.querySelector('#status');
let strokes = [];
let active = null;
let pending = false;
let submitted = false;
function redraw() {
  const rect = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(rect.width * ratio);
  canvas.height = Math.round(rect.height * ratio);
  context.scale(ratio, ratio);
  context.strokeStyle = '#1c285c';
  context.lineWidth = 2.5;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  for (const stroke of strokes) {
    context.beginPath();
    stroke.points.forEach((p, i) => {
      const x = p.x * rect.width,
        y = p.y * rect.height;
      if (i === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.stroke();
  }
  confirm.disabled =
    pending || submitted || !strokes.some((s) => s.points.length >= 2);
}
function point(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
    y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
    t: event.timeStamp,
    pressure: event.pressure,
  };
}
canvas.addEventListener('pointerdown', (e) => {
  if (pending || submitted || active || !e.isPrimary || e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  active = { id: e.pointerId, pointerType: e.pointerType, points: [point(e)] };
  strokes.push(active);
  redraw();
});
canvas.addEventListener('pointermove', (e) => {
  if (active?.id !== e.pointerId) return;
  for (const sample of e.getCoalescedEvents?.() || [e])
    active.points.push(point(sample));
  redraw();
});
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  canvas.addEventListener(event, (e) => {
    if (active?.id !== e.pointerId) return;
    if (event === 'pointerup') active.points.push(point(e));
    active = null;
    redraw();
  });
}
clear.addEventListener('click', () => {
  if (pending) return;
  active = null;
  strokes = [];
  submitted = false;
  status.textContent = '';
  redraw();
});
confirm.addEventListener('click', async () => {
  if (pending || submitted || active || confirm.disabled) return;
  pending = true;
  clear.disabled = true;
  redraw();
  try {
    const response = await fetch('/capture', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        png: canvas.toDataURL('image/png'),
        coordinateSpace: 'normalized-top-left',
        width: canvas.width,
        height: canvas.height,
        strokes: strokes
          .filter((s) => s.points.length >= 2)
          .map(({ pointerType, points }) => ({ pointerType, points })),
      }),
    });
    if (!response.ok) throw new Error('Enregistrement refusé');
    submitted = true;
    status.textContent = 'Signature fictive enregistrée.';
  } catch {
    status.textContent = 'Échec de l’enregistrement. Vous pouvez réessayer.';
  } finally {
    pending = false;
    clear.disabled = false;
    redraw();
  }
});
new ResizeObserver(redraw).observe(canvas);
