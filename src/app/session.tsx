import type { Session } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, use, useEffect, useRef, useState, type ReactNode } from 'react';
import { endSession } from '../lib/once.ts';
import { clearAllPending } from '../lib/pending.ts';
import { supabase } from '../lib/supabase.ts';

interface SessionState {
  /** undefined while the stored session is being read. */
  userId: string | null | undefined;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const queryClient = useQueryClient();
  const current = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const apply = (session: Session | null) => {
      const next = session?.user.id ?? null;
      // Drop everything the previous identity loaded, including responses still on the way.
      if (current.current !== undefined && current.current !== next) queryClient.clear();
      current.current = next;
      setUserId(next);
    };
    const { data } = supabase.auth.onAuthStateChange((_event, session) => apply(session));
    return () => data.subscription.unsubscribe();
  }, [queryClient]);

  const signOut = async () => {
    if (current.current) {
      clearAllPending(current.current);
      endSession(current.current);
    }
    // A local sign-out also works offline and for an account that no longer exists.
    await supabase.auth.signOut({ scope: 'local' });
  };

  return <SessionContext value={{ userId, signOut }}>{children}</SessionContext>;
}

export function useSession(): SessionState {
  const state = use(SessionContext);
  if (!state) throw new Error('useSession outside SessionProvider');
  return state;
}
