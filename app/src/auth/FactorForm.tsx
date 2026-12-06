import { useState } from 'react';
import { View } from 'react-native';
import type { StaffSession } from '@mccarriviera/shared';
import { useApi } from '../api/ApiProvider';
import { Action, Field, Label, styles } from '../components/ui';
import { useSubmission } from './use-submission';

export function FactorForm({
  enrollment = false,
  verified,
  check = () => true,
}: {
  enrollment?: boolean;
  verified: (session: StaffSession) => void;
  check?: () => boolean;
}) {
  const api = useApi();
  const [kind, setKind] = useState<'totp' | 'backup'>('totp');
  const [code, setCode] = useState('');
  const { busy, error, submit } = useSubmission();
  const valid = kind === 'totp' ? /^\d{6}$/.test(code) : code.trim().length > 0;
  const send = () => {
    if (!valid || !check()) return;
    void submit(async (signal) => {
      const input = { kind, code: code.trim() };
      setCode('');
      try {
        const session = await api.verify(input, signal);
        if (!signal.aborted && check()) verified(session);
      } finally {
        input.code = '';
      }
    });
  };
  return (
    <View style={styles.stack}>
      <Label
        text={
          enrollment
            ? 'auth.firstCode'
            : kind === 'totp'
              ? 'auth.codeHelp'
              : 'auth.backupHelp'
        }
        kind="muted"
      />
      <Field
        key={kind}
        label={kind === 'totp' ? 'auth.code' : 'auth.backupCode'}
        value={code}
        onChangeText={setCode}
        autoComplete={kind === 'totp' ? 'one-time-code' : 'off'}
        inputMode={kind === 'totp' ? 'numeric' : 'text'}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={kind === 'totp' ? 6 : 64}
        editable={!busy}
        onSubmitEditing={send}
        returnKeyType="go"
      />
      {error && (
        <View accessibilityRole="alert">
          <Label text={error} />
        </View>
      )}
      <Action
        text={busy ? 'auth.working' : 'auth.verify'}
        onPress={send}
        disabled={busy || !valid}
      />
      {!enrollment && (
        <Action
          text={kind === 'totp' ? 'auth.useBackup' : 'auth.useTotp'}
          secondary
          disabled={busy}
          onPress={() => {
            setKind(kind === 'totp' ? 'backup' : 'totp');
            setCode('');
          }}
        />
      )}
    </View>
  );
}
