'use client';

import { createClientComponentClient } from '@supabase/auth-helpers-nextjs';
import type { Session, SupabaseClient } from '@supabase/auth-helpers-nextjs';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

interface SupabaseContextValue {
  supabase: SupabaseClient;
  session: Session | null;
  setSession: (session: Session | null) => void;
}

const SupabaseContext = createContext<SupabaseContextValue | undefined>(undefined);

interface SupabaseProviderProps {
  children: ReactNode;
  session: Session | null;
}

export function SupabaseProvider({ children, session }: SupabaseProviderProps) {
  const [supabase] = useState(() => createClientComponentClient());
  const [currentSession, setCurrentSession] = useState<Session | null>(session);

  useEffect(() => {
    setCurrentSession(session);
  }, [session]);

  useEffect(() => {
    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setCurrentSession(nextSession);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [supabase]);

  const setSession = useCallback((nextSession: Session | null) => {
    setCurrentSession(nextSession);
  }, []);

  const value = useMemo(
    () => ({
      supabase,
      session: currentSession,
      setSession
    }),
    [currentSession, setSession, supabase]
  );

  return <SupabaseContext.Provider value={value}>{children}</SupabaseContext.Provider>;
}

export function useSupabase() {
  const context = useContext(SupabaseContext);
  if (!context) {
    throw new Error('useSupabase must be used within SupabaseProvider');
  }
  return context;
}
