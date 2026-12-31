import { useLocalSearchParams } from 'expo-router';
import { EditClientForm } from '../../../../clients/ClientForm';
export default function EditClientRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EditClientForm id={id} />;
}
