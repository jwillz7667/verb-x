'use client';

import { ReactNode, useEffect, useMemo, useState } from 'react';
import { ThemeProvider } from '../components/theme-provider';
import { SupabaseProvider } from '../components/supabase-provider';
import {
  QueryClient,
  QueryClientProvider,
  MutationCache,
  QueryCache
} from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import type { PersistQueryClientProviderProps } from '@tanstack/react-query-persist-client';
import { del, get, set } from 'idb-keyval';
import type { Session } from '@supabase/auth-helpers-nextjs';

interface ProvidersProps {
  children: ReactNode;
  session: Session | null;
}

const baseQueryClientOptions = {
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 5 * 60_000,
      retry: 1
    },
    mutations: {
      retry: 0
    }
  },
  queryCache: new QueryCache({
    onError: (error) => {
      console.error('Query error', error);
    }
  }),
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      if (mutation.meta?.onError) {
        mutation.meta.onError(error);
      }
    }
  })
} satisfies Parameters<typeof QueryClient>[0];

export function Providers({ children, session }: ProvidersProps) {
  const [queryClient] = useState(() => new QueryClient(baseQueryClientOptions));
  const [persistOptions, setPersistOptions] = useState<PersistQueryClientProviderProps['persistOptions']>();

  useEffect(() => {
    if (persistOptions) {
      return;
    }

    const persister = createAsyncStoragePersister({
      storage: {
        getItem: async (key) => (await get(key)) ?? null,
        setItem: async (key, value) => {
          await set(key, value);
        },
        removeItem: async (key) => {
          await del(key);
        }
      },
      serialize: (client) => JSON.stringify(client),
      deserialize: (cachedClient) => JSON.parse(cachedClient)
    });

    setPersistOptions({
      persister,
      maxAge: 24 * 60 * 60 * 1000
    });
  }, [persistOptions]);

  const content = useMemo(() => {
    return (
      <SupabaseProvider session={session}>
        {children}
        <ReactQueryDevtools initialIsOpen={false} position="bottom-right" />
      </SupabaseProvider>
    );
  }, [children, session]);

  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      {persistOptions ? (
        <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions} onSuccess={() => queryClient.resumePausedMutations()}>
          {content}
        </PersistQueryClientProvider>
      ) : (
        <QueryClientProvider client={queryClient}>{content}</QueryClientProvider>
      )}
    </ThemeProvider>
  );
}

export default Providers;
