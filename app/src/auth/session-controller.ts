import type { StaffSession } from '@mccarriviera/shared';
import { ApiError, type UnauthorizedContext } from '../api/client';
import type { ApiEnvironment } from '../api/query-client';
import { createSessionClock } from './session-clock';

export type SessionState = {
  status:
    | 'loading'
    | 'unavailable'
    | 'signed-out'
    | 'authenticated'
    | 'backup-confirmation';
  epoch: number;
  session: StaffSession | null;
  ended: boolean;
  signOutFailed: boolean;
  signingOut: boolean;
  warning: boolean;
};
export function createSessionController(environment: ApiEnvironment) {
  let state: SessionState = {
    status: 'loading',
    epoch: 0,
    session: null,
    ended: false,
    signOutFailed: false,
    signingOut: false,
    warning: false,
  };
  const listeners = new Set<() => void>();
  const resumeChecks = new Set<() => void>();
  let clock: ReturnType<typeof createSessionClock> | undefined;
  let generation = 0;
  let accepted = false;
  let signOutAccepted = false;
  const publish = (next: Partial<SessionState>) => {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  };
  function reset(ended = false) {
    generation++;
    accepted = false;
    signOutAccepted = false;
    clock?.dispose();
    clock = undefined;
    environment.clearMemory();
    publish({
      status: 'signed-out',
      epoch: state.epoch + 1,
      session: null,
      ended,
      warning: false,
      signingOut: false,
      signOutFailed: false,
    });
  }
  function accept(session: StaffSession, backupConfirmation = false) {
    if (session.mode !== 'web' || Date.parse(session.expiresAt) <= Date.now()) {
      reset(true);
      return;
    }
    clock?.dispose();
    accepted = true;
    const epoch = generation;
    clock = createSessionClock(session, {
      expire: () => reset(true),
      warning: (warning) => {
        if (state.warning !== warning) publish({ warning });
      },
      refresh: async () => {
        const updated = await environment.api.getSession();
        if (epoch !== generation) throw new ApiError('cancelled');
        publish({ session: updated });
        return updated;
      },
    });
    publish({
      status: backupConfirmation ? 'backup-confirmation' : 'authenticated',
      session,
      ended: false,
      signOutFailed: false,
    });
    clock.check();
  }
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    reset,
    unauthorized(context: UnauthorizedContext = 'session') {
      if (context === 'session')
        reset(accepted || signOutAccepted || state.ended);
    },
    async start() {
      reset();
      const epoch = generation;
      publish({ status: 'loading' });
      try {
        const session = await environment.api.getSession();
        if (epoch === generation) accept(session);
      } catch (error) {
        if (
          epoch === generation &&
          !(error instanceof ApiError && error.kind === 'unauthorized')
        )
          publish({ status: 'unavailable' });
      }
    },
    accept,
    dismissNotice() {
      if (state.ended) publish({ ended: false });
    },
    confirmBackup() {
      if (clock?.check() && state.status === 'backup-confirmation')
        publish({ status: 'authenticated' });
    },
    activity: () => clock?.activity(),
    resume() {
      clock?.check();
      for (const check of resumeChecks) check();
    },
    registerResume(check: () => void) {
      resumeChecks.add(check);
      return () => {
        resumeChecks.delete(check);
      };
    },
    async signOut() {
      if (state.signingOut) return;
      const hadSession = accepted || signOutAccepted;
      reset(); // Remove all protected data before waiting for the server.
      signOutAccepted = hadSession;
      const epoch = generation;
      publish({ signingOut: true });
      try {
        await environment.api.signOut();
        if (epoch === generation) signOutAccepted = false;
      } catch (error) {
        if (
          epoch === generation &&
          !(error instanceof ApiError && error.kind === 'unauthorized')
        )
          publish({ signOutFailed: true });
      } finally {
        if (epoch === generation) publish({ signingOut: false });
      }
    },
    dispose() {
      generation++;
      clock?.dispose();
      resumeChecks.clear();
      environment.clearMemory();
    },
  };
}
export type SessionController = ReturnType<typeof createSessionController>;
