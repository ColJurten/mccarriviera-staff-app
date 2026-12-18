import { useEffect, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import type { VehicleListQuery } from '@mccarriviera/shared';
import {
  Action,
  Field,
  Label,
  Panel,
  Title,
  styles,
  useWide,
} from '../components/ui';
import { useClients } from '../clients/ClientProvider';
import { t } from '../i18n';
import { theme } from '../theme/tokens';
import { useVehicles, defaultVehicleQuery } from './queries';
import { useFleet } from './VehicleProvider';
import { FleetPagination, VehicleList } from './VehicleList';
import { VehicleDetail } from './VehicleDetail';
import { statusLabels } from './VehicleStatusBadge';

function NewVehicleMenu({ close }: { close: () => void }) {
  const { online } = useFleet();
  const { online: clientsOnline } = useClients();
  const router = useRouter();
  return (
    <Panel>
      <Action
        text="vehicle.addTitle"
        disabled={!online}
        onPress={() => {
          close();
          router.push('/vehicles/new');
        }}
      />
      <Action
        text="client.addTitle"
        secondary
        disabled={!clientsOnline}
        onPress={() => {
          close();
          router.push('/clients/new');
        }}
      />
    </Panel>
  );
}
export function HomeFleet() {
  const [page, setPage] = useState(1);
  const [menuOpen, setMenuOpen] = useState(false);
  const query = useVehicles({ ...defaultVehicleQuery, page });
  const lastPage =
    query.data && !query.isPlaceholderData
      ? Math.max(1, Math.ceil(query.data.total / query.data.pageSize))
      : page;
  useEffect(() => {
    if (page > lastPage) setPage(lastPage);
  }, [page, lastPage]);
  const { refresh, refreshing } = useFleet();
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
          <Title text="vehicle.fleet" />
        </View>
        <View style={{ flexDirection: 'row', gap: theme.space.sm }}>
          <Action
            text="vehicle.addMenu"
            label="vehicle.addMenu"
            icon={
              <Ionicons
                name="add"
                size={theme.size.icon}
                color={theme.colors.accentLight}
              />
            }
            compact
            secondary
            expanded={menuOpen}
            onPress={() => setMenuOpen(!menuOpen)}
          />
          <Action
            text={refreshing ? 'vehicle.refreshing' : 'vehicle.refresh'}
            compact
            secondary
            disabled={refreshing}
            onPress={() => {
              void refresh();
            }}
          />
        </View>
      </View>
      {menuOpen && <NewVehicleMenu close={() => setMenuOpen(false)} />}
      {(query.isPending || query.isPlaceholderData) && (
        <Label text="loading.label" />
      )}
      {query.isError && (
        <Panel>
          <Label text="vehicle.failed" />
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
          <VehicleList data={query.data} table />
          <FleetPagination
            {...query.data}
            pending={query.isPlaceholderData}
            change={setPage}
          />
        </>
      )}
    </View>
  );
}
export function VehiclesScreen({ id }: { id?: string }) {
  const wide = useWide();
  const router = useRouter();
  const { listQuery, setListQuery, refresh, refreshing, online } = useFleet();
  const [search, setSearch] = useState(listQuery.search);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeChoices =
    Number(listQuery.status !== defaultVehicleQuery.status) +
    Number(listQuery.sort !== defaultVehicleQuery.sort) +
    Number(listQuery.direction !== defaultVehicleQuery.direction);
  useEffect(() => {
    if (search === listQuery.search) return;
    const timer = setTimeout(() => {
      setListQuery((current) => ({ ...current, search, page: 1 }));
    }, 300);
    return () => clearTimeout(timer);
  }, [search, listQuery.search, setListQuery]);
  const query = useVehicles(listQuery, wide || !id);
  const lastPage =
    query.data && !query.isPlaceholderData
      ? Math.max(1, Math.ceil(query.data.total / query.data.pageSize))
      : listQuery.page;
  useEffect(() => {
    if (listQuery.page > lastPage)
      setListQuery({ ...listQuery, page: lastPage });
  }, [listQuery, lastPage, setListQuery]);
  function criteria(update: Partial<VehicleListQuery>) {
    setListQuery((current) => ({ ...current, ...update, page: 1 }));
  }
  return (
    <View style={styles.stack}>
      {(wide || !id) && (
        <>
          <Label text="vehicle.overline" kind="overline" />
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: theme.space.sm,
            }}
          >
            <Title text="nav.vehicles" />
            <View>
              <Action
                compact
                text="vehicle.addTitle"
                disabled={!online}
                onPress={() => router.push('/vehicles/new')}
              />
            </View>
          </View>
        </>
      )}
      <View
        style={{
          flexDirection: wide ? 'row' : 'column',
          gap: theme.space.lg,
          alignItems: 'flex-start',
        }}
      >
        {(wide || !id) && (
          <View
            style={{ flex: 1, minWidth: 0, width: '100%', gap: theme.space.md }}
          >
            <Field
              label="vehicle.search"
              value={search}
              placeholder={t('vehicle.searchHint')}
              maxLength={80}
              onChangeText={setSearch}
              inputMode="search"
              autoCorrect={false}
            />
            {!wide && (
              <Action
                text="vehicle.filtersAndSort"
                count={activeChoices}
                expanded={filtersOpen}
                compact
                secondary
                onPress={() => setFiltersOpen(!filtersOpen)}
              />
            )}
            {(wide || filtersOpen) && (
              <View style={{ gap: theme.space.md }}>
                <View
                  accessibilityLabel={t('vehicle.filters')}
                  style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    gap: theme.space.sm,
                  }}
                >
                  {(
                    [
                      'all',
                      'available',
                      'rented',
                      'maintenance',
                      'archived',
                    ] as const
                  ).map((status) => (
                    <Action
                      key={status}
                      text={
                        status === 'all' ? 'vehicle.all' : statusLabels[status]
                      }
                      selected={listQuery.status === status}
                      secondary={listQuery.status !== status}
                      onPress={() => criteria({ status })}
                    />
                  ))}
                </View>
                <Label text="vehicle.sort" kind="overline" />
                <View
                  style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    gap: theme.space.sm,
                  }}
                >
                  {(
                    [
                      'default',
                      'plate',
                      'model',
                      'status',
                      'plannedReturn',
                    ] as const
                  ).map((sort) => (
                    <Action
                      key={sort}
                      text={sortLabels[sort]}
                      selected={listQuery.sort === sort}
                      secondary={listQuery.sort !== sort}
                      onPress={() => criteria({ sort })}
                    />
                  ))}
                  <Action
                    text={
                      listQuery.direction === 'asc'
                        ? 'vehicle.ascending'
                        : 'vehicle.descending'
                    }
                    secondary
                    onPress={() =>
                      criteria({
                        direction:
                          listQuery.direction === 'asc' ? 'desc' : 'asc',
                      })
                    }
                  />
                </View>
              </View>
            )}
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
              <Action
                text={refreshing ? 'vehicle.refreshing' : 'vehicle.refresh'}
                compact
                secondary
                disabled={refreshing}
                onPress={() => {
                  void refresh();
                }}
              />
            </View>
            {(query.isPending || query.isPlaceholderData) && (
              <Label text="loading.label" />
            )}
            {query.isError && (
              <Panel>
                <Label text="vehicle.failed" />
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
                <VehicleList data={query.data} selected={id} />
                <FleetPagination
                  {...query.data}
                  pending={query.isPlaceholderData}
                  change={(page) => setListQuery({ ...listQuery, page })}
                />
              </>
            )}
          </View>
        )}
        {(wide || id) && (
          <View style={{ flex: 1, minWidth: 0, width: '100%' }}>
            {id ? (
              <VehicleDetail key={id} id={id} />
            ) : (
              <Panel>
                <Label text="vehicle.select" kind="muted" />
              </Panel>
            )}
          </View>
        )}
      </View>
    </View>
  );
}
const sortLabels = {
  default: 'vehicle.defaultSort',
  plate: 'vehicle.sortPlate',
  model: 'vehicle.sortModel',
  status: 'vehicle.sortStatus',
  plannedReturn: 'vehicle.sortReturn',
} as const;
