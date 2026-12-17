import { Text, View } from 'react-native';
import type { Vehicle } from '@mccarriviera/shared';
import { t } from '../i18n';
import { theme } from '../theme/tokens';
import { styles } from '../components/ui';

export const statusLabels = {
  available: 'vehicle.available',
  rented: 'vehicle.rented',
  maintenance: 'vehicle.maintenance',
  archived: 'vehicle.archived',
} as const;
export function VehicleStatusBadge({ status }: { status: Vehicle['status'] }) {
  const color =
    status === 'rented'
      ? theme.colors.info
      : status === 'maintenance'
        ? theme.colors.attention
        : status === 'archived'
          ? theme.colors.muted
          : theme.colors.accent;
  return (
    <View
      style={{
        flexDirection: 'row',
        gap: theme.space.sm,
        alignItems: 'center',
        alignSelf: 'flex-start',
        borderRadius: theme.radius.chip,
        paddingHorizontal: theme.space.sm,
        paddingVertical: theme.space.xs,
        backgroundColor: theme.colors.field,
      }}
    >
      <View
        style={{
          width: theme.space.sm,
          height: theme.space.sm,
          borderRadius: theme.radius.chip,
          backgroundColor: color,
        }}
      />
      <Text style={[styles.text, { color, fontSize: theme.type.caption }]}>
        {t(statusLabels[status])}
      </Text>
    </View>
  );
}
