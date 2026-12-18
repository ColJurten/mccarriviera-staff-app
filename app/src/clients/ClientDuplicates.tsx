import { useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';
import type { ClientDuplicateWarning } from '@mccarriviera/shared';
import { Action, Label, Panel, Title } from '../components/ui';
import { t, type TranslationKey } from '../i18n';
import { theme } from '../theme/tokens';
import { ClientSummary } from './ClientList';
export function ClientDuplicates({
  warning,
  error,
  busy,
  online,
  close,
  create,
  open,
}: {
  warning: ClientDuplicateWarning;
  error: TranslationKey | null;
  busy: boolean;
  online: boolean;
  close: () => void;
  create: () => void;
  open: (id: string) => void;
}) {
  const [candidate, setCandidate] = useState<string | null>(null);
  return (
    <Modal
      visible
      transparent
      animationType="fade"
      accessibilityLabel={t(
        candidate ? 'client.discardTitle' : 'client.duplicatesTitle',
      )}
      onRequestClose={() => {
        if (!busy) {
          if (candidate) setCandidate(null);
          else close();
        }
      }}
    >
      <View
        testID="client-duplicates-scrim"
        accessibilityViewIsModal
        style={{
          flex: 1,
          backgroundColor: theme.colors.scrim,
          justifyContent: 'center',
          padding: theme.space.lg,
        }}
      >
        <ScrollView
          style={{
            flexGrow: 0,
            width: '100%',
            maxWidth: theme.size.content / 2,
            alignSelf: 'center',
          }}
        >
          <Panel>
            <Title
              text={
                candidate ? 'client.discardTitle' : 'client.duplicatesTitle'
              }
            />
            {!online && <Label text="vehicle.offline" />}
            {error && (
              <View accessibilityRole="alert">
                <Label text={error} />
              </View>
            )}
            {candidate ? (
              <>
                <Label text="client.discardHelp" />
                <Action
                  text="client.keepDraft"
                  secondary
                  onPress={() => setCandidate(null)}
                />
                <Action
                  text="client.discardOpen"
                  onPress={() => open(candidate)}
                />
              </>
            ) : (
              <>
                <Label text="client.duplicatesHelp" />
                {warning.candidates.map((client) => (
                  <View key={client.id} style={{ gap: theme.space.sm }}>
                    <ClientSummary client={client} />
                    <Action
                      text="client.openCandidate"
                      secondary
                      disabled={busy}
                      onPress={() => setCandidate(client.id)}
                    />
                  </View>
                ))}
                <Action
                  text="client.returnForm"
                  secondary
                  disabled={busy}
                  onPress={close}
                />
                <Action
                  text={busy ? 'client.saving' : 'client.createAnyway'}
                  disabled={!online || busy}
                  onPress={create}
                />
              </>
            )}
          </Panel>
        </ScrollView>
      </View>
    </Modal>
  );
}
