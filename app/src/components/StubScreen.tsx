import { View } from 'react-native';
import type { TranslationKey } from '../i18n';
import { Label, Panel, Title, styles } from './ui';

export function StubScreen({
  title,
  description = 'stub.description',
}: {
  title: TranslationKey;
  description?: TranslationKey;
}) {
  return (
    <View style={styles.stack}>
      <Label text="stub.overline" kind="overline" />
      <Title text={title} />
      <Panel>
        <Label text={description} kind="muted" />
      </Panel>
    </View>
  );
}
