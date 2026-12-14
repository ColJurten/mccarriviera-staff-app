import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import type { StaffSession } from '@mccarriviera/shared';
import { Action, Label, styles } from '../components/ui';
import { copyText } from '../platform/clipboard';
import { t } from '../i18n';
import { theme } from '../theme/tokens';
import { enrollmentQr } from './qr';
import { FactorForm } from './FactorForm';

export function EnrollmentForm({
  uri,
  verified,
  check,
}: {
  uri: string;
  verified: (session: StaffSession) => void;
  check: () => boolean;
}) {
  const qr = useMemo(() => enrollmentQr(uri), [uri]);
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <View style={styles.stack}>
      <Label text="auth.setupHelp" kind="muted" />
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={t('auth.qr')}
        testID="auth-qr"
        style={{
          width: '100%',
          maxWidth: 300,
          aspectRatio: 1,
          alignSelf: 'center',
          backgroundColor: theme.colors.paper,
        }}
      >
        {qr.rows.map((row, y) => (
          <View key={y} style={{ flex: 1, flexDirection: 'row' }}>
            {row.map((dark, x) => (
              <View
                key={x}
                style={{
                  flex: 1,
                  backgroundColor: dark
                    ? theme.colors.background
                    : theme.colors.paper,
                }}
              />
            ))}
          </View>
        ))}
      </View>
      <Label text="auth.key" kind="overline" />
      <Text selectable testID="auth-key" style={styles.text}>
        {qr.key}
      </Text>
      <Action
        text="auth.copyKey"
        secondary
        onPress={() => {
          void copyText(qr.key).then(setCopied);
        }}
      />
      {copied !== null && (
        <Label text={copied ? 'auth.copied' : 'auth.copyFailed'} />
      )}
      <FactorForm enrollment verified={verified} check={check} />
    </View>
  );
}
