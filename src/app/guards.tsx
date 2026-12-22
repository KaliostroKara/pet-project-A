import type { ReactNode } from 'react';
import { Navigate, Outlet } from 'react-router';
import { MascotProvider } from '../components/mascot/MascotProvider.tsx';
import { Button, ErrorNote, Loading } from '../components/ui/index.tsx';
import { uk } from '../content/uk.ts';
import { useMe } from '../hooks/queries.ts';
import { useStartup } from '../hooks/useStartup.ts';
import { ApiError, type Me } from '../lib/api.ts';
import { gateFor, isActiveAdmin, type GatePath } from '../lib/gate.ts';
import { useSession } from './session.tsx';

/** Login and registration are only for visitors without a session. */
export function AnonOnly() {
  const { userId } = useSession();
  if (userId === undefined) return <Loading page />;
  return userId ? <Navigate to="/" replace /> : <Outlet />;
}

/** Loads the signed-in profile. A failed refresh keeps the last known state on screen. */
function WithMe({ children }: { children: (me: Me) => ReactNode }) {
  const { userId, signOut } = useSession();
  const me = useMe();
  if (userId === undefined) return <Loading page />;
  if (userId === null) return <Navigate to="/login" replace />;
  if (me.data) {
    return (
      <>
        {me.isError && <div className="mb-4"><ErrorNote error={uk.common.offline} onRetry={() => void me.refetch()} /></div>}
        {children(me.data)}
      </>
    );
  }
  if (me.isError) {
    const missing = me.error instanceof ApiError && me.error.code === 'not_found';
    return (
      <div className="flex flex-col items-start gap-4">
        <ErrorNote error={missing ? uk.gate.missing : me.error} onRetry={() => void me.refetch()} />
        <Button variant="secondary" onClick={() => void signOut()}>{uk.common.signOut}</Button>
      </div>
    );
  }
  return <Loading page />;
}

/** A gate screen is shown only to the user whom that gate currently holds. */
export function GateScreen({ path, children }: { path: GatePath; children: ReactNode }) {
  return <WithMe>{(me) => (gateFor(me) === path ? children : <Navigate to="/" replace />)}</WithMe>;
}

function Startup({ me, children }: { me: Me; children: ReactNode }) {
  const startup = useStartup(me.id);
  if (startup.isPending) return <Loading page />;
  return (
    <>
      {startup.isError && (
        <div className="mb-4"><ErrorNote error={uk.lobby.bonusFailed} onRetry={() => void startup.refetch()} /></div>
      )}
      {children}
    </>
  );
}

export function ApprovedOnly() {
  return (
    <WithMe>
      {(me) => {
        const gate = gateFor(me);
        return gate ? <Navigate to={gate} replace /> : <MascotProvider me={me}><Startup me={me}><Outlet /></Startup></MascotProvider>;
      }}
    </WithMe>
  );
}

export function AdminOnly() {
  return <WithMe>{(me) => (isActiveAdmin(me) ? <Outlet /> : <Navigate to="/" replace />)}</WithMe>;
}
