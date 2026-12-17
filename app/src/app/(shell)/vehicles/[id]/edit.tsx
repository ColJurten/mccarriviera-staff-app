import { useLocalSearchParams } from 'expo-router';
import { EditVehicleForm } from '../../../../vehicles/VehicleForm';
export default function EditVehicleRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EditVehicleForm id={id} />;
}
