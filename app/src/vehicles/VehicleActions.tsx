import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Modal, View } from 'react-native';
import type { Vehicle } from '@mccarriviera/shared';
import { useApi } from '../api/ApiProvider';
import { Action, Label, Panel, Title, styles } from '../components/ui';
import { t } from '../i18n';
import { theme } from '../theme/tokens';
import { useFleet } from './VehicleProvider';
import { useVehicleTask } from './use-vehicle-task';

export function VehicleActions({ vehicle }: { vehicle: Vehicle }) {
  const [confirm, setConfirm] = useState(false);
  const api = useApi();
  const router = useRouter();
  const { refresh } = useFleet();
  const task = useVehicleTask(() => setConfirm(false));
  const archived = vehicle.status === 'archived';
  async function submit() {
    await task.run(
      async (signal) => {
        await (archived
          ? api.restoreVehicle(vehicle.id, signal)
          : api.archiveVehicle(vehicle.id, signal));
        if (signal.aborted) return;
        setConfirm(false);
        await refresh();
      },
      () => setConfirm(false),
    );
  }
  return (
    <View style={styles.stack}>
      <View
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.sm }}
      >
        {!archived && (
          <Action
            text="vehicle.edit"
            secondary
            disabled={!task.online || task.busy}
            onPress={() => router.push(`/vehicles/${vehicle.id}/edit`)}
          />
        )}
        {vehicle.status !== 'rented' && (
          <Action
            text={archived ? 'vehicle.restore' : 'vehicle.archive'}
            secondary
            disabled={!task.online || task.busy}
            onPress={() => setConfirm(true)}
          />
        )}
      </View>
      {task.error && (
        <View accessibilityRole="alert">
          <Label text={task.error} />
        </View>
      )}
      <Modal
        visible={confirm}
        accessibilityLabel={t(
          archived ? 'vehicle.restoreQuestion' : 'vehicle.archiveQuestion',
        )}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!task.busy) setConfirm(false);
        }}
      >
        <View
          testID="vehicle-confirmation-scrim"
          style={{
            flex: 1,
            backgroundColor: theme.colors.scrim,
            justifyContent: 'center',
            padding: theme.space.lg,
          }}
          accessibilityViewIsModal
        >
          <View
            testID="vehicle-confirmation-panel"
            style={{
              width: '100%',
              maxWidth: theme.size.content / 2,
              alignSelf: 'center',
            }}
          >
            <Panel>
              <Title
                text={
                  archived
                    ? 'vehicle.restoreQuestion'
                    : 'vehicle.archiveQuestion'
                }
              />
              <Label
                text={archived ? 'vehicle.restoreHelp' : 'vehicle.archiveHelp'}
              />
              {!task.online && (
                <View accessibilityRole="alert">
                  <Label text="vehicle.offline" />
                </View>
              )}
              <Action
                text="vehicle.cancel"
                secondary
                disabled={task.busy}
                onPress={() => setConfirm(false)}
              />
              <Action
                text={
                  task.busy
                    ? 'vehicle.saving'
                    : archived
                      ? 'vehicle.restore'
                      : 'vehicle.archive'
                }
                disabled={!task.online || task.busy}
                onPress={() => {
                  void submit();
                }}
              />
            </Panel>
          </View>
        </View>
      </Modal>
    </View>
  );
}
