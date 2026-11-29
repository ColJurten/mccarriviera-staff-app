import { fr } from './fr';
export type TranslationKey = keyof typeof fr;
export const catalogues: Record<
  string,
  Readonly<Record<TranslationKey, string>>
> = { fr };
export function t(key: TranslationKey): string {
  const value = fr[key];
  if (!value) throw new Error('Missing translation');
  return value;
}
