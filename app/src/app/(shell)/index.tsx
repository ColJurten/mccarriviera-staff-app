import { StyleSheet, View } from 'react-native';
import { Action, Label, Panel, Title, useWide } from '../../components/ui';
import { HomeFleet } from '../../vehicles/VehiclesScreen';
import { theme } from '../../theme/tokens';
export default function Home() {
  const wide = useWide();
  return (
    <View style={s.stack}>
      <Label text="home.overline" kind="overline" />
      <Title text="home.title" />
      <Label text="home.description" kind="muted" />
      <View style={[s.stack, wide && s.row]}>
        <View style={s.card}>
          <Panel large>
            <Title text="depart.title" />
            <Label text="home.departDescription" kind="muted" />
            <Action href="/depart" text="depart.title" />
          </Panel>
        </View>
        <View style={s.card}>
          <Panel large>
            <Title text="retour.title" />
            <Label text="home.retourDescription" kind="muted" />
            <Action href="/retour" text="retour.title" secondary />
          </Panel>
        </View>
      </View>
      <HomeFleet />
    </View>
  );
}
const s = StyleSheet.create({
  stack: { gap: theme.space.lg },
  row: { flexDirection: 'row' },
  card: { flex: 1 },
});
