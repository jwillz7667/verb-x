import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Login from './page';

const pushMock = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
  useSearchParams: () => ({ get: () => null })
}));

const signInWithPasswordMock = jest.fn(async () => ({
  data: { session: { access_token: 'token' } },
  error: null
}));

jest.mock('@/components/supabase-provider', () => ({
  useSupabase: () => ({
    supabase: {
      auth: {
        signInWithPassword: signInWithPasswordMock,
        signInWithOAuth: jest.fn()
      }
    },
    setSession: jest.fn(),
    session: null
  })
}));

const setAccessCookieMock = jest.fn(async () => undefined);

jest.mock('./actions', () => ({
  setAccessCookie: (...args: unknown[]) => setAccessCookieMock(...args)
}));

describe('Login screen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('submits credentials to Supabase', async () => {
    render(<Login />);

    await userEvent.type(screen.getByLabelText(/Email/i), 'test@example.com');
    await userEvent.type(screen.getByLabelText(/Password/i), 'hunter2!!');

    fireEvent.submit(screen.getByRole('button', { name: /sign in/i }).closest('form')!);

    await waitFor(() => {
      expect(signInWithPasswordMock).toHaveBeenCalledWith({
        email: 'test@example.com',
        password: 'hunter2!!'
      });
      expect(setAccessCookieMock).toHaveBeenCalledWith('token');
      expect(pushMock).toHaveBeenCalledWith('/dashboard');
    });
  });
});
