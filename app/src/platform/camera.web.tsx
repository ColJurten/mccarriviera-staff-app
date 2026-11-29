import { useEffect, useImperativeHandle, useRef } from 'react';
import type { CameraProps } from './contracts';

export function Camera({ label, onFailure, ref }: CameraProps) {
  const video = useRef<HTMLVideoElement>(null);
  const failureHandler = useRef(onFailure);
  useEffect(() => {
    failureHandler.current = onFailure;
  }, [onFailure]);
  useImperativeHandle(
    ref,
    () => ({
      async capture() {
        const element = video.current;
        if (!element?.videoWidth) return null;
        const canvas = document.createElement('canvas');
        canvas.width = element.videoWidth;
        canvas.height = element.videoHeight;
        const context = canvas.getContext('2d');
        if (!context) return null;
        context.drawImage(element, 0, 0);
        return new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/jpeg', 0.9),
        );
      },
    }),
    [],
  );
  useEffect(() => {
    let released = false;
    let stream: MediaStream | undefined;
    if (!navigator.mediaDevices?.getUserMedia) {
      failureHandler.current('unsupported');
      return;
    }
    void navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      })
      .then(async (result) => {
        if (released) {
          result.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = result;
        if (video.current) {
          video.current.srcObject = result;
          await video.current.play();
        }
      })
      .catch((error: unknown) => {
        stream?.getTracks().forEach((track) => track.stop());
        if (!released)
          failureHandler.current(
            error instanceof DOMException && error.name === 'NotAllowedError'
              ? 'denied'
              : 'unavailable',
          );
      });
    const element = video.current;
    return () => {
      released = true;
      stream?.getTracks().forEach((track) => track.stop());
      if (element) element.srcObject = null;
    };
  }, []);
  return (
    <video
      ref={video}
      aria-label={label}
      muted
      playsInline
      style={{ width: '100%' }}
    />
  );
}
