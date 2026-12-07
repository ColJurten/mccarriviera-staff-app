import { useState } from 'react';
import { Text, View } from 'react-native';
import { Action, Label, styles } from '../components/ui';

export function BackupCodes({
  codes,
  confirm,
}: {
  codes: string[];
  confirm: () => void;
}) {
  const [saved, setSaved] = useState(false);
  return (
    <View style={styles.stack}>
      <Label text="auth.backupNotice" />
      <View testID="backup-codes" style={styles.stack}>
        {codes.map((code, index) => (
          <Text key={index} selectable style={styles.text}>
            {code}
          </Text>
        ))}
      </View>
      <Action
        text={saved ? 'auth.saved' : 'auth.saveConfirmation'}
        secondary
        onPress={() => setSaved(!saved)}
      />
      <Action text="nav.next" disabled={!saved} onPress={confirm} />
    </View>
  );
}
