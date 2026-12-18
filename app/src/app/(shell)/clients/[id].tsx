import { useLocalSearchParams } from 'expo-router';
import { ClientsScreen } from '../../../clients/ClientsScreen';
export default function ClientRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ClientsScreen id={id} />;
}
