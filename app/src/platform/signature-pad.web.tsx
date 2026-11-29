import { useEffect, useImperativeHandle, useRef } from 'react';
import { theme } from '../theme/tokens';
import type { Point, SignatureProps } from './contracts';

export function SignaturePad({ label, ref }: SignatureProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Point[][]>([]);
  const activePointer = useRef<number | null>(null);
  const paint = () => {
    const element = canvas.current;
    const ctx = element?.getContext('2d');
    if (!element || !ctx) return;
    ctx.fillStyle = theme.colors.paper;
    ctx.fillRect(0, 0, element.width, element.height);
    ctx.strokeStyle = theme.colors.onAccent;
    ctx.fillStyle = theme.colors.onAccent;
    ctx.lineWidth = 2 * (window.devicePixelRatio || 1);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const stroke of strokes.current) {
      ctx.beginPath();
      stroke.forEach((p, i) => {
        if (i === 0) ctx.moveTo(p.x * element.width, p.y * element.height);
        else ctx.lineTo(p.x * element.width, p.y * element.height);
      });
      ctx.stroke();
      if (stroke.length === 1 && stroke[0]) {
        ctx.beginPath();
        ctx.arc(
          stroke[0].x * element.width,
          stroke[0].y * element.height,
          ctx.lineWidth / 2,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    }
  };
  useImperativeHandle(ref, () => ({
    clear() {
      strokes.current = [];
      activePointer.current = null;
      paint();
    },
    async capture() {
      if (
        !canvas.current ||
        strokes.current.length === 0 ||
        activePointer.current !== null
      )
        return null;
      const points = strokes.current.map((stroke) =>
        stroke.map((point) => ({ ...point })),
      );
      const image = await new Promise<Blob | null>((resolve) =>
        canvas.current!.toBlob(resolve, 'image/png'),
      );
      return image ? { image, strokes: points } : null;
    },
  }));
  useEffect(() => {
    const element = canvas.current!;
    const resize = () => {
      const box = element.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      element.width = Math.max(1, Math.round(box.width * ratio));
      element.height = Math.max(1, Math.round(box.height * ratio));
      paint();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    return () => {
      observer.disconnect();
      strokes.current = [];
    };
  }, []);
  const point = (event: React.PointerEvent<HTMLCanvasElement>): Point => {
    const box = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)),
      y: Math.max(0, Math.min(1, (event.clientY - box.top) / box.height)),
    };
  };
  return (
    <canvas
      ref={canvas}
      aria-label={label}
      style={{
        width: '100%',
        height: 300,
        touchAction: 'none',
        backgroundColor: theme.colors.paper,
      }}
      onPointerDown={(event) => {
        if (
          activePointer.current !== null ||
          (event.pointerType === 'mouse' && event.button !== 0)
        )
          return;
        event.preventDefault();
        activePointer.current = event.pointerId;
        event.currentTarget.setPointerCapture(event.pointerId);
        strokes.current.push([point(event)]);
        paint();
      }}
      onPointerMove={(event) => {
        if (event.pointerId === activePointer.current) {
          strokes.current.at(-1)?.push(point(event));
          paint();
        }
      }}
      onPointerUp={(event) => {
        if (event.pointerId === activePointer.current) {
          activePointer.current = null;
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      }}
      onLostPointerCapture={() => {
        activePointer.current = null;
      }}
      onPointerCancel={() => {
        activePointer.current = null;
      }}
    />
  );
}
