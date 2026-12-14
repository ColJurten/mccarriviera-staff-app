import { Text, View } from 'react-native';
import { useSession } from '../../auth/SessionProvider';
import { buildVersion } from '../../auth/build-version';
import { Action, Label, Panel, Title, styles } from '../../components/ui';
export default function Settings() {
  const { state, controller } = useSession();
  return (
    <View style={styles.stack}>
      <Title text="nav.settings" />
      <Panel>
        <Label text="settings.staff" kind="overline" />
        <Text style={styles.text}>{state.session?.displayName}</Text>
        <Label text="settings.version" kind="overline" />
        <Text style={styles.text}>{buildVersion}</Text>
      </Panel>
      <Action
        text="auth.signOut"
        secondary
        onPress={() => {
          void controller.signOut();
        }}
      />
    </View>
  );
}
