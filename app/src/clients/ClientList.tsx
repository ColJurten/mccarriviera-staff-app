import { Link } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import type { ClientList as ClientPage } from '@mccarriviera/shared';
import { Action, Label, styles } from '../components/ui';
import { t } from '../i18n';
import { theme } from '../theme/tokens';
import { useClients } from './ClientProvider';
import { formatDate } from './form';
export function ClientSummary({
  client,
}: {
  client: ClientPage['items'][number];
}) {
  return (
    <>
      <Text style={[styles.text, { fontFamily: theme.fonts.bold }]}>
        {client.lastName.toLocaleUpperCase('fr-FR')}
        {client.firstName ? ` ${client.firstName}` : ''}
      </Text>
      <Text style={[styles.text, styles.muted]}>
        {formatDate(client.birthDate) || t('client.blank')}
        {t('common.separator')}
        {client.city || t('client.blank')}
      </Text>
    </>
  );
}
export function ClientList({
  data,
  selected,
}: {
  data: ClientPage;
  selected?: string | undefined;
}) {
  const { online } = useClients();
  return (
    <View testID="client-list" style={{ gap: theme.space.sm }}>
      {data.items.map((client) => (
        <Link key={client.id} href={`/clients/${client.id}`} asChild>
          <Pressable
            accessibilityRole="link"
            testID={`client-row-${client.id}`}
            accessibilityState={{ selected: selected === client.id }}
            style={{
              padding: theme.space.md,
              gap: theme.space.sm,
              borderWidth: 1,
              borderRadius: theme.radius.card,
              borderColor:
                selected === client.id
                  ? theme.colors.borderGold
                  : theme.colors.border,
              backgroundColor:
                selected === client.id
                  ? theme.colors.selected
                  : theme.colors.surface,
            }}
          >
            <ClientSummary client={client} />
          </Pressable>
        </Link>
      ))}
      {!data.items.length && (
        <>
          <Label text="client.empty" kind="muted" />
          <Action
            text="client.addTitle"
            {...(online ? { href: '/clients/new' } : {})}
            disabled={!online}
            compact
          />
        </>
      )}
    </View>
  );
}
export function ClientPagination({
  data,
  pending,
  change,
}: {
  data: ClientPage;
  pending: boolean;
  change: (page: number) => void;
}) {
  const pages = Math.ceil(data.total / data.pageSize);
  if (pages <= 1) return null;
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: theme.space.sm,
        alignItems: 'center',
      }}
    >
      <Action
        text="client.previousPage"
        compact
        secondary
        disabled={pending || data.page <= 1}
        onPress={() => change(data.page - 1)}
      />
      <Text style={styles.text}>
        {t('client.page')}
        {data.page}
        {t('client.pageOf')}
        {pages}
      </Text>
      <Action
        text="client.nextPage"
        compact
        secondary
        disabled={pending || data.page >= pages}
        onPress={() => change(data.page + 1)}
      />
    </View>
  );
}
