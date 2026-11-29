import { StyleSheet, View } from 'react-native';
import { theme } from '../theme/tokens';
import { Action, Label, Title } from './ui';

// Deliberately accepts no error object: request bodies and stacks never reach UI.
export function ErrorScreen({ retry }: { retry: () => void }) {
  return (
    <View style={s.root} testID="safe-error">
      <Title text="error.title" />
      <Label text="error.description" kind="muted" />
      <Action onPress={retry} text="error.retry" />
    </View>
  );
}
const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: theme.colors.background,
    justifyContent: 'center',
    padding: theme.space.lg,
    gap: theme.space.lg,
  },
});
