import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { StaffSession } from '@mccarriviera/shared';
import { Action, Label, Panel, Title, Wordmark } from '../components/ui';
import { useSession } from '../auth/SessionProvider';
import { SignInForm, type Enrollment } from '../auth/SignInForm';
import { EnrollmentForm } from '../auth/EnrollmentForm';
import { FactorForm } from '../auth/FactorForm';
import { BackupCodes } from '../auth/BackupCodes';
import { createFlowClock } from '../auth/flow-clock';
import { useApiEnvironment } from '../api/ApiProvider';
import { t } from '../i18n';
import { theme } from '../theme/tokens';

function Flow() {
  const { state, controller } = useSession();
  const { environment } = useApiEnvironment();
  const [email, setEmail] = useState('');
  const [step, setStep] = useState<
    'password' | 'enrollment' | 'challenge' | 'backup'
  >('password');
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [flowEpoch, setFlowEpoch] = useState(0);
  const [expired, setExpired] = useState(false);
  const [replaceEnrollment, setReplaceEnrollment] = useState(false);
  const settingUp = useRef(false);
  const [clock] = useState(() =>
    createFlowClock(() => {
      environment.clearMemory();
      setEnrollment(null);
      setStep('password');
      setFlowEpoch((value) => value + 1);
      setExpired(true);
      if (settingUp.current) setReplaceEnrollment(true);
      settingUp.current = false;
    }),
  );
  useEffect(() => {
    const stop = controller.registerResume(clock.check);
    return () => {
      stop();
      clock.stop();
    };
  }, [clock, controller]);
  const verified = (session: StaffSession) => {
    clock.stop();
    setReplaceEnrollment(false);
    if (enrollment) {
      // Remove the key/URI as soon as the first code has been accepted.
      setEnrollment({ totpURI: '', backupCodes: enrollment.backupCodes });
      setStep('backup');
      controller.accept(session, true);
    } else controller.accept(session);
  };
  if (state.status === 'loading')
    return (
      <ActivityIndicator
        color={theme.colors.accent}
        accessibilityLabel={t('loading.label')}
      />
    );
  if (state.status === 'unavailable')
    return (
      <>
        <Label text="auth.failed" />
        <Action
          text="error.retry"
          onPress={() => {
            void controller.start();
          }}
        />
      </>
    );
  return (
    <>
      <Title
        text={
          step === 'enrollment'
            ? 'auth.setupTitle'
            : step === 'challenge'
              ? 'auth.factorTitle'
              : step === 'backup'
                ? 'auth.backupTitle'
                : 'nav.signIn'
        }
      />
      {state.ended && (
        <View accessibilityRole="alert">
          <Label text="session.ended" />
        </View>
      )}
      {expired && (
        <View accessibilityRole="alert">
          <Label text="auth.flowExpired" />
        </View>
      )}
      {replaceEnrollment && <Label text="auth.replaceEnrollment" />}
      {state.signingOut ? (
        <Label text="auth.signingOut" />
      ) : state.signOutFailed ? (
        <>
          <View accessibilityRole="alert">
            <Label text="auth.signOutFailed" />
          </View>
          <Action
            text="auth.retrySignOut"
            onPress={() => {
              void controller.signOut();
            }}
          />
        </>
      ) : (
        <>
          {step === 'password' && (
            <SignInForm
              key={flowEpoch}
              email={email}
              changeEmail={setEmail}
              attempt={() => {
                controller.dismissNotice();
                setExpired(false);
              }}
              begin={(startedAt, setup) => {
                settingUp.current = setup;
                if (!clock.begin(startedAt)) return false;
                setExpired(false);
                return true;
              }}
              check={clock.check}
              challenge={() => setStep('challenge')}
              enroll={(value) => {
                setEnrollment(value);
                setStep('enrollment');
              }}
            />
          )}
          {step === 'enrollment' && enrollment && (
            <EnrollmentForm
              uri={enrollment.totpURI}
              verified={verified}
              check={clock.check}
            />
          )}
          {step === 'challenge' && (
            <FactorForm verified={verified} check={clock.check} />
          )}
          {step === 'backup' && enrollment && (
            <BackupCodes
              codes={enrollment.backupCodes}
              confirm={() => {
                setEnrollment(null);
                controller.confirmBackup();
              }}
            />
          )}
          {step === 'backup' && (
            <Action
              text="auth.signOut"
              secondary
              onPress={() => {
                void controller.signOut();
              }}
            />
          )}
        </>
      )}
    </>
  );
}
export default function SignIn() {
  const { state } = useSession();
  return (
    <SafeAreaView style={s.root}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={s.scroll}
      >
        <View style={s.content}>
          <Wordmark />
          <Panel>
            <Flow key={state.epoch} />
          </Panel>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  scroll: { flexGrow: 1, justifyContent: 'center' },
  content: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 520,
    padding: theme.space.lg,
    gap: theme.space.lg,
  },
});
