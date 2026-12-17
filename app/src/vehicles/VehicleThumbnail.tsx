import Ionicons from '@expo/vector-icons/Ionicons';
import { View } from 'react-native';
import { t } from '../i18n';
import { theme } from '../theme/tokens';

// The eventual photo occupies this same slot; reference photo IDs arrive in #36.
export function VehicleThumbnail() {
  return (
    <View
      testID="vehicle-thumbnail"
      accessibilityRole="image"
      accessibilityLabel={t('vehicle.thumbnail')}
      style={{
        width: theme.size.vehicleThumbnailWidth,
        height: theme.size.vehicleThumbnailHeight,
        flexShrink: 0,
        borderRadius: theme.radius.control,
        backgroundColor: theme.colors.field,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: theme.colors.borderField,
      }}
    >
      <Ionicons
        name="car-sport-outline"
        size={theme.type.section}
        color={theme.colors.muted}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
    </View>
  );
}
