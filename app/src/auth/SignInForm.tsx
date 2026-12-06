import { useState } from 'react';
import type { z } from 'zod';
import type { enrollmentResponseSchema } from '@mccarriviera/shared';
import { View } from 'react-native';
import { useApi } from '../api/ApiProvider';
import { Action, Field, Label, styles } from '../components/ui';
import { useSubmission } from './use-submission';

export type Enrollment = z.infer<typeof enrollmentResponseSchema>;
export function SignInForm({
  challenge,
  enroll,
}: {
  challenge: () => void;
  enroll: (value: Enrollment) => void;
}) {
  const api = useApi();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, submit } = useSubmission();
  const send = () => {
    if (!email.trim() || !password) return;
    void submit(async () => {
      const input = { email: email.trim(), password };
      setPassword('');
      try {
        const result = await api.signIn(input);
        if (result.next === 'enrollment')
          enroll(await api.enroll({ password: input.password }));
        else challenge();
      } finally {
        input.password = '';
      }
    });
  };
  return (
    <View style={styles.stack}>
      <Label text="auth.introduction" kind="muted" />
      <Field
        label="auth.email"
        value={email}
        onChangeText={setEmail}
        autoComplete="username"
        textContentType="username"
        inputMode="email"
        autoCapitalize="none"
        autoCorrect={false}
        editable={!busy}
        maxLength={254}
        onSubmitEditing={send}
      />
      <Field
        label="auth.password"
        value={password}
        onChangeText={setPassword}
        autoComplete="current-password"
        textContentType="password"
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        editable={!busy}
        maxLength={128}
        onSubmitEditing={send}
        returnKeyType="go"
      />
      {error && (
        <View accessibilityRole="alert">
          <Label text={error} />
        </View>
      )}
      <Action
        text={busy ? 'auth.working' : 'auth.signIn'}
        onPress={send}
        disabled={busy || !email.trim() || !password}
      />
    </View>
  );
}
