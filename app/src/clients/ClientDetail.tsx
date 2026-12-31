import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { Action, Label, Panel, Title, styles, useWide } from '../components/ui';
import { t } from '../i18n';
import { theme } from '../theme/tokens';
import { useClients } from './ClientProvider';
import { useClient, isClientId } from './queries';
import { clientError } from './use-client-task';
import {
  age,
  dateFields,
  documentChoices,
  fieldLabels,
  formatDate,
  groups,
  titleChoices,
} from './form';
export function ClientDetail({ id }: { id: string }) {
  const query = useClient(id);
  const router = useRouter();
  const wide = useWide();
  const { refresh, refreshing, online } = useClients();
  const client = query.data;
  return (
    <View testID="client-detail" style={styles.stack}>
      <Title text="detail.client" />
      <View
        style={{
          gap: theme.space.sm,
          flexDirection: wide ? 'row' : 'column',
          flexWrap: 'wrap',
        }}
      >
        <Action text="nav.back" href="/clients" secondary compact={wide} />
        <Action
          text={refreshing ? 'client.refreshing' : 'client.refresh'}
          secondary
          compact={wide}
          disabled={refreshing}
          onPress={() => {
            void refresh();
          }}
        />
      </View>
      {!isClientId(id) && <Label text="client.notFound" />}
      {isClientId(id) && query.isPending && <Label text="loading.label" />}
      {query.isError && (
        <View accessibilityRole="alert">
          <Label text={clientError(query.error)} />
          <Action
            text="error.retry"
            onPress={() => {
              void query.refetch();
            }}
          />
        </View>
      )}
      {client && (
        <>
          <Action
            text="client.edit"
            compact
            secondary
            disabled={!online}
            onPress={() => router.push(`/clients/${id}/edit`)}
          />
          {!!client.missingDepartFields.length && (
            <View
              testID="client-missing"
              accessibilityRole="alert"
              style={{ gap: theme.space.sm }}
            >
              <Text style={[styles.text, { color: theme.colors.attention }]}>
                {t('client.missing')}
              </Text>
              {client.missingDepartFields.map((key) => (
                <Text
                  key={key}
                  style={[styles.text, { color: theme.colors.attention }]}
                >
                  {t(fieldLabels[key])}
                </Text>
              ))}
            </View>
          )}
          {groups.map((group) => (
            <Panel key={group.title}>
              <Label text={group.title} kind="overline" />
              {group.fields.map((key) => {
                const value = client[key];
                const shown =
                  key === 'title'
                    ? t(titleChoices[client.title ?? ''])
                    : key === 'idDocType'
                      ? t(documentChoices[client.idDocType ?? ''])
                      : dateFields.includes(key)
                        ? formatDate(value)
                        : value;
                return (
                  <View key={key} style={{ gap: theme.space.xs }}>
                    <Label text={fieldLabels[key]} kind="muted" />
                    <Text selectable style={styles.text}>
                      {shown || t('client.blank')}
                      {key === 'birthDate' && client.birthDate
                        ? `${t('common.separator')}${age(client.birthDate)}${t('client.years')}`
                        : ''}
                    </Text>
                  </View>
                );
              })}
            </Panel>
          ))}
          <Panel>
            <Label text="client.documents" kind="overline" />
            <Label text="client.noDocuments" kind="muted" />
          </Panel>
          <Panel>
            <Label text="client.history" kind="overline" />
            <Label text="client.noHistory" kind="muted" />
          </Panel>
        </>
      )}
    </View>
  );
}
