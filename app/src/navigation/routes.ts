import type { TranslationKey } from '../i18n';

export const destinations = [
  { href: '/', label: 'nav.home', icon: 'home-outline' },
  { href: '/vehicles', label: 'nav.vehicles', icon: 'car-outline' },
  { href: '/clients', label: 'nav.clients', icon: 'people-outline' },
  { href: '/contracts', label: 'nav.contracts', icon: 'document-text-outline' },
] as const;
export const collections = {
  vehicles: { title: 'nav.vehicles', detail: 'detail.vehicle' },
  clients: { title: 'nav.clients', detail: 'detail.client' },
  contracts: { title: 'nav.contracts', detail: 'detail.contract' },
} as const satisfies Record<
  string,
  { title: TranslationKey; detail: TranslationKey }
>;
export type Collection = keyof typeof collections;
export const flows = {
  depart: [
    'step.vehicle',
    'step.client',
    'step.price',
    'step.preview',
    'step.signature',
  ],
  retour: [
    'step.vehicle',
    'step.information',
    'step.preview',
    'step.signature',
  ],
} as const satisfies Record<string, readonly TranslationKey[]>;
export type Flow = keyof typeof flows;
export function isDestinationSelected(path: string, href: string): boolean {
  return href === '/'
    ? path === '/'
    : path === href || path.startsWith(`${href}/`);
}
