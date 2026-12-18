import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import type {
  Client,
  ClientDuplicateWarning,
  CreateClient,
} from '@mccarriviera/shared';
import { useApi } from '../api/ApiProvider';
import { Action, Field, Label, Panel, Title, styles } from '../components/ui';
import { t } from '../i18n';
import { theme } from '../theme/tokens';
import { useClients } from './ClientProvider';
import { clientError, useClientTask } from './use-client-task';
import { isClientId, useClient } from './queries';
import {
  dateFields,
  documentChoices,
  fieldLabels,
  groups,
  initialFields,
  maskDate,
  titleChoices,
  validateClientForm,
  type ClientField,
} from './form';
import { ClientDuplicates } from './ClientDuplicates';
export function EditClientForm({ id }: { id: string }) {
  const query = useClient(id);
  if (isClientId(id) && query.isPending) return <Label text="loading.label" />;
  if (!query.data)
    return (
      <Panel>
        <Label
          text={query.isError ? clientError(query.error) : 'client.notFound'}
        />
        {query.isError && (
          <Action
            text="error.retry"
            onPress={() => {
              void query.refetch();
            }}
          />
        )}
        <Action text="nav.back" href="/clients" secondary />
      </Panel>
    );
  return <ClientForm key={id} client={query.data} />;
}
export function ClientForm({ client }: { client?: Client }) {
  const api = useApi();
  const router = useRouter();
  const { refresh } = useClients();
  const [baseline, setBaseline] = useState(() => initialFields(client));
  const [fields, setFields] = useState(baseline);
  const [errors, setErrors] = useState<
    ReturnType<typeof validateClientForm>['errors']
  >({});
  const [warning, setWarning] = useState<ClientDuplicateWarning | null>(null);
  const task = useClientTask(() => {
    setFields(initialFields());
    setBaseline(initialFields());
    setErrors({});
    setWarning(null);
  });
  function update(key: ClientField, value: string) {
    setFields((current) => ({
      ...current,
      [key]: dateFields.includes(key) ? maskDate(value) : value,
    }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  }
  async function submit(confirmDuplicates = false) {
    const validation = validateClientForm(
      fields,
      client ? baseline : undefined,
    );
    setErrors(validation.errors);
    if (Object.keys(validation.errors).length) return;
    if (validation.unchanged) {
      router.replace(`/clients/${client!.id}`);
      return;
    }
    await task.run(async (signal) => {
      const saved = client
        ? await api.editClient(client.id, validation.input, signal)
        : await api.createClient(
            { ...validation.input, confirmDuplicates } as CreateClient,
            signal,
          );
      if (signal.aborted) return;
      if ('outcome' in saved) {
        setWarning(saved);
        return;
      }
      await refresh();
      if (!signal.aborted) {
        setFields(initialFields());
        setBaseline(initialFields());
        setWarning(null);
        router.replace(`/clients/${saved.id}`);
      }
    });
  }
  return (
    <View style={styles.stack}>
      <Title text={client ? 'client.editTitle' : 'client.addTitle'} />
      <Label text="client.requiredHelp" kind="muted" />
      {groups.map((group) => (
        <Panel key={group.title}>
          <Label text={group.title} kind="overline" />
          {group.fields.map((key) => {
            const choices =
              key === 'title'
                ? titleChoices
                : key === 'idDocType'
                  ? documentChoices
                  : null;
            const date = dateFields.includes(key);
            return (
              <View key={key} style={{ gap: theme.space.xs }}>
                {choices ? (
                  <>
                    <Label text={fieldLabels[key]} kind="overline" />
                    <View
                      accessibilityLabel={t(fieldLabels[key])}
                      style={{
                        flexDirection: 'row',
                        flexWrap: 'wrap',
                        gap: theme.space.sm,
                      }}
                    >
                      {Object.entries(choices).map(([value, label]) => (
                        <Action
                          key={value}
                          text={label}
                          compact
                          selected={fields[key] === value}
                          secondary={fields[key] !== value}
                          disabled={task.busy}
                          onPress={() => update(key, value)}
                        />
                      ))}
                    </View>
                  </>
                ) : (
                  <Field
                    label={fieldLabels[key]}
                    value={fields[key]}
                    editable={!task.busy}
                    autoComplete="off"
                    importantForAutofill="no"
                    textContentType="none"
                    autoCorrect={false}
                    autoCapitalize={key === 'email' ? 'none' : 'sentences'}
                    inputMode={
                      date
                        ? 'numeric'
                        : key === 'email'
                          ? 'email'
                          : key === 'phone' || key === 'localPhone'
                            ? 'tel'
                            : 'text'
                    }
                    keyboardType={
                      date
                        ? 'number-pad'
                        : key === 'email'
                          ? 'email-address'
                          : key === 'phone' || key === 'localPhone'
                            ? 'phone-pad'
                            : 'default'
                    }
                    placeholder={date ? t('client.dateHint') : undefined}
                    onChangeText={(value) => update(key, value)}
                  />
                )}
                {errors[key] && (
                  <View accessibilityRole="alert">
                    <Label text={errors[key]} />
                  </View>
                )}
              </View>
            );
          })}
        </Panel>
      ))}
      {client && (
        <Text style={[styles.text, styles.muted]}>
          {t('client.snapshotNote')}
        </Text>
      )}
      {task.error && !warning && (
        <View accessibilityRole="alert">
          <Label text={task.error} />
        </View>
      )}
      <Action
        text={task.busy ? 'client.saving' : 'client.save'}
        disabled={!task.online || task.busy}
        onPress={() => {
          void submit();
        }}
      />
      <Action
        text="client.cancel"
        secondary
        disabled={task.busy}
        onPress={() =>
          router.replace(client ? `/clients/${client.id}` : '/clients')
        }
      />
      {warning && (
        <ClientDuplicates
          warning={warning}
          error={task.error}
          busy={task.busy}
          online={task.online}
          close={() => setWarning(null)}
          create={() => {
            void submit(true);
          }}
          open={(id) => {
            setFields(initialFields());
            setWarning(null);
            router.replace(`/clients/${id}`);
          }}
        />
      )}
    </View>
  );
}
