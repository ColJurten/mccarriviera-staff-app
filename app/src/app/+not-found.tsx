import { View } from 'react-native';
import { StubScreen } from '../components/StubScreen';
import { Action, styles } from '../components/ui';
export default function NotFound() {
  return (
    <View style={styles.stack}>
      <StubScreen title="notFound.title" description="notFound.description" />
      <Action href="/" text="nav.finish" />
    </View>
  );
}
