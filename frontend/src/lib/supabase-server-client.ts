import { cookies, headers } from 'next/headers';
import { createServerComponentClient } from '@supabase/auth-helpers-nextjs';

export function supabaseServerClient() {
  const cookieStore = cookies();
  const headerStore = headers();
  return createServerComponentClient({
    cookies: () => cookieStore,
    headers: () => headerStore
  });
}
