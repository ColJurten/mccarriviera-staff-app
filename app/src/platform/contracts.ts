import type { Ref } from 'react';

export type CapabilityFailure = 'unsupported' | 'denied' | 'unavailable';
export interface CameraHandle {
  capture(): Promise<Blob | null>;
}
export interface CameraProps {
  label: string;
  onFailure: (reason: CapabilityFailure) => void;
  ref?: Ref<CameraHandle>;
}
export interface Point {
  x: number;
  y: number;
}
export interface SignatureCapture {
  image: Blob;
  strokes: Point[][];
}
export interface SignatureHandle {
  clear(): void;
  capture(): Promise<SignatureCapture | null>;
}
export interface SignatureProps {
  label: string;
  ref?: Ref<SignatureHandle>;
}
export type ShareResult = 'shared' | 'cancelled' | 'unsupported';
export interface DisposableViewer {
  dispose(): void;
}
