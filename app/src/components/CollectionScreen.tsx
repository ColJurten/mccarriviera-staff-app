import { View, StyleSheet } from 'react-native';
import { collections, type Collection } from '../navigation/routes';
import { theme } from '../theme/tokens';
import { Action, Label, Panel, Title, useWide } from './ui';

export function CollectionScreen({
  collection,
  detail = false,
}: {
  collection: Collection;
  detail?: boolean;
}) {
  const wide = useWide();
  const item = collections[collection];
  return (
    <View style={s.stack}>
      <Label text="stub.overline" kind="overline" />
      <Title text={!wide && detail ? item.detail : item.title} />
      <View style={[s.stack, wide && s.columns]}>
        {(wide || !detail) && (
          <View style={s.column}>
            <Panel>
              <Label text="stub.description" kind="muted" />
              <Action
                href={`/${collection}/demo`}
                text="stub.example"
                secondary
              />
              <Label text="stub.synthetic" kind="muted" />
            </Panel>
          </View>
        )}
        {(wide || detail) && (
          <View style={s.column}>
            <Panel>
              {detail ? (
                <>
                  {wide && <Title text={item.detail} />}
                  <Label text="stub.description" kind="muted" />
                  <Label text="stub.synthetic" kind="muted" />
                  <Action href={`/${collection}`} text="nav.back" secondary />
                </>
              ) : (
                <Label text="stub.select" kind="muted" />
              )}
            </Panel>
          </View>
        )}
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  stack: { gap: theme.space.lg },
  columns: { flexDirection: 'row', alignItems: 'flex-start' },
  column: { flex: 1, minWidth: 0 },
});
