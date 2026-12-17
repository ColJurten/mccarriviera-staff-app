import {
  createVehicleSchema,
  editVehicleSchema,
  type Vehicle,
  type EditVehicle,
} from '@mccarriviera/shared';
import type { TranslationKey } from '../i18n';

export const fuelLabels = {
  unleaded_95: 'vehicle.unleaded',
  unleaded_98: 'vehicle.super',
  diesel: 'vehicle.diesel',
  electric: 'vehicle.electric',
  hybrid: 'vehicle.hybrid',
  lpg: 'vehicle.lpg',
  other: 'vehicle.otherFuel',
} as const;
export type FormFields = {
  plate: string;
  makeModel: string;
  colour: string;
  fuelType: Vehicle['fuelType'];
  currentKm: string;
  currentFuel: string;
  notes: string;
};
export function initialFields(vehicle?: Vehicle): FormFields {
  return {
    plate: vehicle?.plate ?? '',
    makeModel: vehicle?.makeModel ?? '',
    colour: vehicle?.colour ?? '',
    fuelType: vehicle?.fuelType ?? 'unleaded_95',
    currentKm: vehicle ? String(vehicle.currentKm) : '',
    currentFuel: vehicle ? String(vehicle.currentFuel) : '8',
    notes: vehicle?.notes ?? '',
  };
}
export function validateVehicleForm(
  fields: FormFields,
  vehicle?: Vehicle,
): {
  input: EditVehicle;
  errors: Partial<Record<keyof FormFields, TranslationKey>>;
} {
  const input = {
    plate: fields.plate,
    makeModel: fields.makeModel,
    colour: fields.colour || null,
    fuelType: fields.fuelType,
    notes: fields.notes || null,
    ...(vehicle?.status === 'rented'
      ? {}
      : {
          currentKm: /^\d+$/.test(fields.currentKm)
            ? Number(fields.currentKm)
            : NaN,
          currentFuel: /^\d+$/.test(fields.currentFuel)
            ? Number(fields.currentFuel)
            : NaN,
        }),
  };
  const result = (vehicle ? editVehicleSchema : createVehicleSchema).safeParse(
    input,
  );
  const errors: Partial<Record<keyof FormFields, TranslationKey>> = {};
  if (!result.success)
    for (const issue of result.error.issues) {
      const field = issue.path[0] as keyof FormFields;
      errors[field] =
        field === 'currentKm'
          ? 'vehicle.invalidKm'
          : field === 'currentFuel'
            ? 'vehicle.invalidFuel'
            : 'vehicle.invalidField';
    }
  // Preserve the typed plate; schema output uppercases it for server storage only.
  return { input, errors };
}
