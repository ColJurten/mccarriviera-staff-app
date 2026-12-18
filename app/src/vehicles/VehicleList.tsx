import { Link } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import type { VehicleList as FleetList } from '@mccarriviera/shared';
import { Action, Label, styles, useWide } from '../components/ui';
import { t } from '../i18n';
import { theme } from '../theme/tokens';
import { VehicleThumbnail } from './VehicleThumbnail';
import { VehicleStatusBadge } from './VehicleStatusBadge';

export const formatDate = (value: string | null) =>
  value ? new Date(value).toLocaleString('fr-FR') : t('vehicle.blank');
export function VehicleList({
  data,
  table = false,
  selected,
}: {
  data: FleetList;
  table?: boolean;
  selected?: string | undefined;
}) {
  const wide = useWide() && table;
  return (
    <View testID="fleet-list" style={{ gap: theme.space.sm }}>
      {wide && (
        <View
          style={{
            flexDirection: 'row',
            gap: theme.space.md,
            padding: theme.space.md,
          }}
        >
          {(
            [
              'vehicle.identity',
              'vehicle.plate',
              'vehicle.km',
              'vehicle.status',
              'vehicle.plannedReturn',
            ] as const
          ).map((text, index) => (
            <View key={text} style={{ flex: index === 0 ? 2 : 1, minWidth: 0 }}>
              <Label text={text} kind="overline" />
            </View>
          ))}
        </View>
      )}
      {data.items.map((vehicle) => (
        <Link key={vehicle.id} href={`/vehicles/${vehicle.id}`} asChild>
          <Pressable
            testID={`vehicle-row-${vehicle.id}`}
            accessibilityRole="link"
            accessibilityLabel={`${vehicle.plate} · ${vehicle.makeModel}`}
            accessibilityState={{ selected: selected === vehicle.id }}
            style={{
              padding: theme.space.md,
              borderRadius: theme.radius.card,
              borderWidth: 1,
              borderColor:
                selected === vehicle.id
                  ? theme.colors.borderGold
                  : theme.colors.border,
              backgroundColor:
                selected === vehicle.id
                  ? theme.colors.selected
                  : theme.colors.surface,
              gap: theme.space.md,
              flexDirection: wide ? 'row' : 'column',
            }}
          >
            <View
              style={{
                flex: wide ? 2 : undefined,
                minWidth: 0,
                flexDirection: 'row',
                gap: theme.space.md,
              }}
            >
              <VehicleThumbnail />
              <View style={{ flex: 1, gap: theme.space.xs }}>
                <Text style={[styles.text, { fontFamily: theme.fonts.bold }]}>
                  {vehicle.makeModel}
                </Text>
                {!wide && <Text style={styles.text}>{vehicle.plate}</Text>}
                {!vehicle.hasReferenceSet && (
                  <Label text="vehicle.missingReference" kind="muted" />
                )}
              </View>
            </View>
            {wide && (
              <Text style={[styles.text, { flex: 1 }]}>{vehicle.plate}</Text>
            )}
            <Text style={[styles.text, { flex: wide ? 1 : undefined }]}>
              {vehicle.currentKm.toLocaleString('fr-FR')}
              {t('vehicle.kmUnit')}
            </Text>
            <View style={{ flex: wide ? 1 : undefined }}>
              <VehicleStatusBadge status={vehicle.status} />
            </View>
            {(wide || vehicle.status === 'rented') && (
              <View style={{ flex: wide ? 1 : undefined }}>
                {vehicle.status === 'rented' && (
                  <Text style={styles.text}>
                    {vehicle.renterName ?? t('vehicle.blank')}
                  </Text>
                )}
                <Text style={[styles.text, styles.muted]}>
                  {formatDate(vehicle.plannedReturn)}
                </Text>
              </View>
            )}
          </Pressable>
        </Link>
      ))}
      {!data.items.length && <Label text="vehicle.empty" kind="muted" />}
    </View>
  );
}
export function FleetPagination({
  page,
  total,
  pageSize,
  change,
  pending = false,
}: {
  page: number;
  total: number;
  pageSize: number;
  change: (page: number) => void;
  pending?: boolean;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: theme.space.sm,
        alignItems: 'center',
      }}
    >
      <Action
        text="vehicle.previousPage"
        secondary
        disabled={pending || page <= 1}
        onPress={() => change(page - 1)}
      />
      <Text style={styles.text}>
        {t('vehicle.page')}
        {page}
        {t('vehicle.pageOf')}
        {pages}
      </Text>
      <Action
        text="vehicle.nextPage"
        secondary
        disabled={pending || page >= pages}
        onPress={() => change(page + 1)}
      />
    </View>
  );
}
