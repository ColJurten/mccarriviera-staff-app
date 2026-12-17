import { useLocalSearchParams } from 'expo-router';
import { VehiclesScreen } from '../../../vehicles/VehiclesScreen';
export default function VehicleRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <VehiclesScreen id={id} />;
}
