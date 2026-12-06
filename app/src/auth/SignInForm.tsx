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
  email,
  changeEmail,
  begin,
  check,
  attempt = () => {},
}: {
  challenge: () => void;
  enroll: (value: Enrollment) => void;
  email: string;
  changeEmail: (email: string) => void;
  begin: (startedAt: number, enrollment: boolean) => boolean;
  check: () => boolean;
  attempt?: () => void;
}) {
  const api = useApi();
  const [password, setPassword] = useState('');
  const { busy, error, submit } = useSubmission();
  const send = () => {
    if (!email.trim() || !password || !check()) return;
    attempt();
    void submit(async (signal) => {
      const input = { email: email.trim(), password };
      const startedAt = Date.now();
      setPassword('');
      try {
        const result = await api.signIn(input, signal);
        if (signal.aborted || !begin(startedAt, result.next === 'enrollment'))
          return;
        if (result.next === 'enrollment') {
          const value = await api.enroll({ password: input.password }, signal);
          if (!signal.aborted && check()) enroll(value);
        } else challenge();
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
        onChangeText={changeEmail}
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
