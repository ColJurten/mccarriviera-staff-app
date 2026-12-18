import { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import {
  Action,
  Field,
  Label,
  Panel,
  Title,
  styles,
  useWide,
} from '../components/ui';
import { t } from '../i18n';
import { theme } from '../theme/tokens';
import { useClients } from './ClientProvider';
import { useClients as useClientList } from './queries';
import { ClientList, ClientPagination } from './ClientList';
import { ClientDetail } from './ClientDetail';
export function ClientsScreen({ id }: { id?: string }) {
  const wide = useWide();
  const router = useRouter();
  const { online, listQuery, setListQuery, refresh, refreshing } = useClients();
  const [search, setSearch] = useState(listQuery.search);
  useEffect(() => {
    if (search.trim() === listQuery.search) return;
    const timer = setTimeout(
      () =>
        setListQuery((current) => ({
          ...current,
          search: search.trim(),
          page: 1,
        })),
      300,
    );
    return () => clearTimeout(timer);
  }, [search, listQuery.search, setListQuery]);
  const query = useClientList(listQuery, wide || !id);
  const lastPage =
    query.data && !query.isPlaceholderData
      ? Math.max(1, Math.ceil(query.data.total / query.data.pageSize))
      : listQuery.page;
  useEffect(() => {
    if (listQuery.page > lastPage)
      setListQuery((current) => ({ ...current, page: lastPage }));
  }, [listQuery.page, lastPage, setListQuery]);
  return (
    <View style={styles.stack}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.space.sm,
        }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Title text="nav.clients" />
        </View>
        <Action
          text="client.addTitle"
          compact
          disabled={!online}
          onPress={() => router.push('/clients/new')}
        />
      </View>
      <View
        style={{
          flexDirection: wide ? 'row' : 'column',
          gap: theme.space.lg,
          alignItems: 'flex-start',
        }}
      >
        {(wide || !id) && (
          <View
            style={{ flex: 1, width: '100%', minWidth: 0, gap: theme.space.md }}
          >
            <Field
              label="client.search"
              placeholder={t('client.searchHint')}
              maxLength={161}
              value={search}
              onChangeText={setSearch}
              inputMode="search"
              autoComplete="off"
              importantForAutofill="no"
              autoCorrect={false}
            />
            <Action
              text={refreshing ? 'client.refreshing' : 'client.refresh'}
              compact
              secondary
              disabled={refreshing}
              onPress={() => {
                void refresh();
              }}
            />
            {(query.isPending || query.isPlaceholderData) && (
              <Label text="loading.label" />
            )}
            {query.isError && (
              <Panel>
                <Label text="client.failed" />
                <Action
                  text="error.retry"
                  onPress={() => {
                    void query.refetch();
                  }}
                />
              </Panel>
            )}
            {query.data && (
              <>
                <ClientList data={query.data} selected={id} />
                <ClientPagination
                  data={query.data}
                  pending={query.isPlaceholderData}
                  change={(page) =>
                    setListQuery((current) => ({ ...current, page }))
                  }
                />
              </>
            )}
          </View>
        )}
        {(wide || id) && (
          <View style={{ flex: 1, width: '100%', minWidth: 0 }}>
            {id ? (
              <ClientDetail key={id} id={id} />
            ) : (
              <Panel>
                <Label text="client.select" kind="muted" />
              </Panel>
            )}
          </View>
        )}
      </View>
    </View>
  );
}
