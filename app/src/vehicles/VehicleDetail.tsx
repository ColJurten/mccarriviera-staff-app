import { useState } from 'react';
import { Text, View } from 'react-native';
import { Action, Label, Panel, Title, styles, useWide } from '../components/ui';
import { t, type TranslationKey } from '../i18n';
import { theme } from '../theme/tokens';
import { isVehicleId, useVehicle } from './queries';
import { useFleet } from './VehicleProvider';
import { VehicleStatusBadge } from './VehicleStatusBadge';
import { VehicleActions } from './VehicleActions';
import { formatDate } from './VehicleList';
import { vehicleError } from './use-vehicle-task';
import { fuelLabels } from './form';

function Value({ label, value }: { label: TranslationKey; value: string }) {
  return (
    <View style={{ gap: theme.space.xs }}>
      <Label text={label} kind="overline" />
      <Text selectable style={styles.text}>
        {value}
      </Text>
    </View>
  );
}
export function VehicleDetail({ id }: { id: string }) {
  const wide = useWide();
  const query = useVehicle(id);
  const [repairedOpen, setRepairedOpen] = useState(false);
  const { refresh, refreshing } = useFleet();
  const vehicle = query.data;
  return (
    <View testID="vehicle-detail" style={styles.stack}>
      <Title text="detail.vehicle" />
      <Action text="nav.back" href="/vehicles" compact={wide} secondary />
      <Action
        text={refreshing ? 'vehicle.refreshing' : 'vehicle.refresh'}
        compact={wide}
        secondary
        onPress={() => {
          void refresh();
        }}
        disabled={refreshing}
      />
      {!isVehicleId(id) && <Label text="vehicle.notFound" />}
      {isVehicleId(id) && query.isPending && <Label text="loading.label" />}
      {query.isError && (
        <View accessibilityRole="alert">
          <Label text={vehicleError(query.error)} />
          <Action
            text="error.retry"
            onPress={() => {
              void query.refetch();
            }}
          />
        </View>
      )}
      {vehicle && (
        <>
          <Panel>
            <Text style={[styles.title, { fontSize: theme.type.section }]}>
              {vehicle.makeModel}
            </Text>
            <VehicleStatusBadge status={vehicle.status} />
            <Value label="vehicle.plate" value={vehicle.plate} />
            <Value
              label="vehicle.colour"
              value={vehicle.colour || t('vehicle.blank')}
            />
            <Value
              label="vehicle.fuelType"
              value={t(fuelLabels[vehicle.fuelType])}
            />
            <Value
              label="vehicle.km"
              value={`${vehicle.currentKm.toLocaleString('fr-FR')}${t('vehicle.kmUnit')}`}
            />
            <Value
              label="vehicle.fuel"
              value={`${vehicle.currentFuel}${t('vehicle.eighths')}`}
            />
            <Value
              label="vehicle.notes"
              value={vehicle.notes || t('vehicle.noNotes')}
            />
            <VehicleActions key={vehicle.id} vehicle={vehicle} />
          </Panel>
          <Panel>
            <Label text="vehicle.reference" kind="overline" />
            {vehicle.currentReference ? (
              <>
                <Text style={styles.text}>
                  {formatDate(vehicle.currentReference.takenAt)}
                </Text>
                <Text style={styles.text}>
                  {vehicle.currentReference.author.displayName}
                </Text>
                <Label text="vehicle.referenceDeferred" kind="muted" />
              </>
            ) : (
              <Label text="vehicle.missingReference" kind="muted" />
            )}
          </Panel>
          <Panel>
            <Label text="vehicle.damages" kind="overline" />
            {!vehicle.openDamages.length && (
              <Label text="vehicle.noDamages" kind="muted" />
            )}
            {vehicle.openDamages.map((damage) => (
              <Text key={damage.id} style={styles.text}>
                {damage.comment}
              </Text>
            ))}
            <Action
              text="vehicle.repairedDamages"
              secondary
              selected={repairedOpen}
              onPress={() => setRepairedOpen(!repairedOpen)}
            />
            {repairedOpen && !vehicle.repairedDamages.length && (
              <Label text="vehicle.noRepairedDamages" kind="muted" />
            )}
            {repairedOpen &&
              vehicle.repairedDamages.map((damage) => (
                <Text key={damage.id} style={styles.text}>
                  {damage.comment}
                </Text>
              ))}
          </Panel>
          <Panel>
            <Label text="vehicle.documents" kind="overline" />
            <Label text="vehicle.noDocuments" kind="muted" />
          </Panel>
          <Panel>
            <Label text="vehicle.contract" kind="overline" />
            {vehicle.activeContract ? (
              <>
                <Value
                  label="vehicle.renter"
                  value={
                    vehicle.activeContract.renterName ?? t('vehicle.blank')
                  }
                />
                <Value
                  label="vehicle.departure"
                  value={formatDate(vehicle.activeContract.departureAt)}
                />
                <Value
                  label="vehicle.plannedReturn"
                  value={formatDate(vehicle.activeContract.plannedReturn)}
                />
              </>
            ) : (
              <Label text="vehicle.noContract" kind="muted" />
            )}
          </Panel>
          <Panel>
            <Label text="vehicle.history" kind="overline" />
            {!vehicle.contractHistory.length &&
              !vehicle.maintenanceHistory.length && (
                <Label text="vehicle.noHistory" kind="muted" />
              )}
            {vehicle.contractHistory.map((contract) => (
              <Text key={contract.id} style={styles.text}>
                {contract.number ?? t('vehicle.blank')}
                {t('vehicle.separator')}
                {contract.renterName ?? t('vehicle.blank')}
                {t('vehicle.separator')}
                {formatDate(contract.departureAt)}
                {t('vehicle.separator')}
                {formatDate(contract.returnedAt)}
              </Text>
            ))}
            {vehicle.maintenanceHistory.map((entry) => (
              <Text key={entry.id} style={styles.text}>
                {entry.description}
                {t('vehicle.separator')}
                {entry.startedOn}
              </Text>
            ))}
          </Panel>
        </>
      )}
    </View>
  );
}
