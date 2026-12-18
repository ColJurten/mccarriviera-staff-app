import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import type { CreateVehicle, Vehicle } from '@mccarriviera/shared';
import { useApi } from '../api/ApiProvider';
import { ApiError } from '../api/client';
import { Action, Field, Label, Panel, Title, styles } from '../components/ui';
import { t } from '../i18n';
import { theme } from '../theme/tokens';
import {
  fuelLabels,
  initialFields,
  validateVehicleForm,
  type FormFields,
} from './form';
import { useFleet } from './VehicleProvider';
import { vehicleError, useVehicleTask } from './use-vehicle-task';
import { isVehicleId, useVehicle } from './queries';

export function EditVehicleForm({ id }: { id: string }) {
  const query = useVehicle(id);
  if (isVehicleId(id) && query.isPending) return <Label text="loading.label" />;
  if (!query.data)
    return (
      <Panel>
        <Label
          text={query.isError ? vehicleError(query.error) : 'vehicle.notFound'}
        />
        {query.isError && (
          <Action
            text="error.retry"
            onPress={() => {
              void query.refetch();
            }}
          />
        )}
        <Action href="/vehicles" text="nav.back" secondary />
      </Panel>
    );
  // Retain identity edits across a conflict refresh; km/fuel restrictions use current server status.
  return <VehicleForm key={id} vehicle={query.data} />;
}
export function VehicleForm({ vehicle }: { vehicle?: Vehicle }) {
  const api = useApi();
  const router = useRouter();
  const { refresh } = useFleet();
  const [fields, setFields] = useState(() => initialFields(vehicle));
  const [errors, setErrors] = useState<
    ReturnType<typeof validateVehicleForm>['errors']
  >({});
  const task = useVehicleTask(() => {
    setFields(initialFields());
    setErrors({});
  });
  const rented = vehicle?.status === 'rented';
  if (vehicle?.status === 'archived')
    return (
      <Panel>
        <Label text="vehicle.archivedEdit" />
        <Action href={`/vehicles/${vehicle.id}`} text="nav.back" secondary />
      </Panel>
    );
  function update<K extends keyof FormFields>(key: K, value: FormFields[K]) {
    setFields((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  }
  async function submit() {
    const validation = validateVehicleForm(fields, vehicle);
    setErrors(validation.errors);
    if (Object.keys(validation.errors).length) return;
    await task.run(
      async (signal) => {
        const saved = vehicle
          ? await api.editVehicle(vehicle.id, validation.input, signal)
          : await api.createVehicle(validation.input as CreateVehicle, signal);
        if (signal.aborted) return;
        await refresh();
        if (!signal.aborted) {
          setFields(initialFields());
          router.replace(`/vehicles/${saved.id}`);
        }
      },
      (failure) => {
        if (
          failure instanceof ApiError &&
          failure.code === 'vehicle_plate_exists'
        )
          setErrors({ plate: 'vehicle.duplicate' });
      },
    );
  }
  return (
    <View style={styles.stack}>
      <Title text={vehicle ? 'vehicle.editTitle' : 'vehicle.addTitle'} />
      <Panel>
        {(['plate', 'makeModel', 'colour'] as const).map((key) => (
          <View key={key} style={{ gap: theme.space.xs }}>
            <Field
              label={`vehicle.${key}`}
              value={fields[key]}
              editable={!task.busy}
              autoCapitalize={key === 'plate' ? 'characters' : 'sentences'}
              autoCorrect={false}
              onChangeText={(value) => update(key, value)}
            />
            {errors[key] && (
              <View accessibilityRole="alert">
                <Label text={errors[key]} />
              </View>
            )}
          </View>
        ))}
        <Label text="vehicle.fuelType" kind="overline" />
        <View
          accessibilityLabel={t('vehicle.fuelType')}
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: theme.space.sm,
          }}
        >
          {(Object.keys(fuelLabels) as Array<keyof typeof fuelLabels>).map(
            (fuel) => (
              <View
                key={fuel}
                style={{
                  borderWidth: 1,
                  borderRadius: theme.radius.control,
                  borderColor:
                    fields.fuelType === fuel
                      ? theme.colors.accent
                      : theme.colors.border,
                }}
              >
                <Action
                  text={fuelLabels[fuel]}
                  selected={fields.fuelType === fuel}
                  secondary={fields.fuelType !== fuel}
                  disabled={task.busy}
                  onPress={() => update('fuelType', fuel)}
                />
              </View>
            ),
          )}
        </View>
        {(['currentKm', 'currentFuel'] as const).map((key) => (
          <View key={key} style={{ gap: theme.space.xs }}>
            <Field
              label={key === 'currentKm' ? 'vehicle.km' : 'vehicle.fuel'}
              value={rented ? String(vehicle[key]) : fields[key]}
              inputMode="numeric"
              keyboardType="number-pad"
              editable={!rented && !task.busy}
              onChangeText={(value) => update(key, value)}
            />
            {errors[key] && (
              <View accessibilityRole="alert">
                <Label text={errors[key]} />
              </View>
            )}
          </View>
        ))}
        {rented && <Label text="vehicle.rentedReadOnly" kind="muted" />}
        <Field
          label="vehicle.notes"
          value={fields.notes}
          multiline
          editable={!task.busy}
          onChangeText={(value) => update('notes', value)}
        />
        {errors.notes && (
          <View accessibilityRole="alert">
            <Label text={errors.notes} />
          </View>
        )}
        {task.error && task.error !== 'vehicle.duplicate' && (
          <View accessibilityRole="alert">
            <Label text={task.error} />
          </View>
        )}
        <Text style={[styles.text, styles.muted]}>
          {t('vehicle.requiredHelp')}
        </Text>
        <Action
          text={task.busy ? 'vehicle.saving' : 'vehicle.save'}
          disabled={!task.online || task.busy}
          onPress={() => {
            void submit();
          }}
        />
        <Action
          text="vehicle.cancel"
          disabled={task.busy}
          onPress={() =>
            router.replace(vehicle ? `/vehicles/${vehicle.id}` : '/vehicles')
          }
          secondary
        />
      </Panel>
    </View>
  );
}
