'use client';

import { useState, useTransition } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useSupabase } from '@/components/supabase-provider';
import { setAccessCookie } from './actions';
import { useRouter, useSearchParams } from 'next/navigation';

const schema = z.object({
  email: z.string().email(),
  pass: z.string().min(8)
});

type FormValues = z.infer<typeof schema>;

export default function Login() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { supabase, setSession } = useSupabase();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting }
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      email: '',
      pass: ''
    }
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const redirectTo = searchParams.get('redirectedFrom') ?? '/dashboard';

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const { data, error } = await supabase.auth.signInWithPassword({
      email: values.email,
      password: values.pass
    });

    if (error || !data.session) {
      setFormError(error?.message ?? 'Unable to sign in with those credentials.');
      return;
    }

    setSession(data.session);
    await setAccessCookie(data.session.access_token);
    startTransition(() => {
      router.push(redirectTo);
    });
  });

  const oauthLogin = async (provider: 'github' | 'google') => {
    await supabase.auth.signInWithOAuth({ provider });
  };

  return (
    <main
      style={{
        display: 'flex',
        justifyContent: 'center',
        padding: '4rem 1rem'
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '400px',
          borderRadius: '1rem',
          border: '1px solid #e2e8f0',
          backgroundColor: '#ffffff',
          padding: '2rem',
          boxShadow: '0 25px 50px -12px rgba(15, 23, 42, 0.15)'
        }}
      >
        <h1 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '0.5rem' }}>Welcome Back</h1>
        <p style={{ color: '#475569', marginBottom: '1.5rem' }}>Sign in to access your agent dashboards.</p>
        <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <span style={{ fontWeight: 500 }}>Email</span>
            <Input type="email" placeholder="you@example.com" autoComplete="email" {...register('email')} />
            {errors.email ? (
              <span style={{ color: '#b91c1c', fontSize: '0.85rem' }}>{errors.email.message}</span>
            ) : null}
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <span style={{ fontWeight: 500 }}>Password</span>
            <Input type="password" placeholder="••••••••" autoComplete="current-password" {...register('pass')} />
            {errors.pass ? (
              <span style={{ color: '#b91c1c', fontSize: '0.85rem' }}>{errors.pass.message}</span>
            ) : null}
          </label>
          {formError ? (
            <div style={{ color: '#b91c1c', fontSize: '0.9rem' }}>{formError}</div>
          ) : null}
          <Button type="submit" disabled={isSubmitting || isPending}>
            {isSubmitting || isPending ? 'Signing in…' : 'Sign In'}
          </Button>
        </form>
        <div style={{ marginTop: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <Button variant="outline" onClick={() => oauthLogin('github')}>
            Continue with GitHub
          </Button>
          <Button variant="outline" onClick={() => oauthLogin('google')}>
            Continue with Google
          </Button>
        </div>
      </div>
    </main>
  );
}
