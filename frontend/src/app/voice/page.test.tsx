import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TextEncoder, TextDecoder } from 'util';

import VoicePage from './page';

jest.mock('@/components/supabase-provider', () => {
  const channel = {
    on: jest.fn().mockReturnThis(),
    subscribe: jest.fn().mockResolvedValue(undefined)
  };
  return {
    useSupabase: () => ({
      session: { access_token: 'test-token' },
      supabase: {
        channel: jest.fn(() => channel),
        removeChannel: jest.fn()
      }
    })
  };
});

const swrMutate = jest.fn().mockResolvedValue(undefined);

jest.mock('swr', () => {
  return {
    __esModule: true,
    default: jest.fn(() => ({ data: [], isLoading: false, mutate: swrMutate }))
  };
});

const mockSocket = {
  on: jest.fn(function (this: any, _event: string, _handler: (...args: unknown[]) => void) {
    return this;
  }),
  emit: jest.fn(),
  disconnect: jest.fn(),
  removeAllListeners: jest.fn()
};

jest.mock('socket.io-client', () => ({
  __esModule: true,
  default: jest.fn(() => mockSocket)
}));

describe('VoicePage', () => {
  const originalFetch = global.fetch;
  const originalCrypto = global.crypto;
  const originalTextEncoder = global.TextEncoder;
  const originalTextDecoder = global.TextDecoder;

  const renderWithClient = (ui: React.ReactElement) => {
    const queryClient = new QueryClient();
    return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
  };

  beforeEach(() => {
    jest.clearAllMocks();

    const fetchMock = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>();
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/agents')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([{ id: 'agent-1', name: 'Support Agent' }])
        } as Response);
      }

      if (url.endsWith('/api/voice/sessions')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([])
        } as Response);
      }

      if (url.endsWith('/api/voice/twilio') && (!init || init.method === 'GET')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ hasConfig: false })
        } as Response);
      }

      if (init?.method === 'POST' && url.endsWith('/api/voice/twilio')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({})
        } as Response);
      }

      return Promise.reject(new Error(`Unhandled fetch: ${url}`));
    });

    global.fetch = fetchMock as unknown as typeof fetch;

    const subtle = {
      importKey: jest.fn(() => Promise.resolve({} as CryptoKey)),
      deriveKey: jest.fn(() => Promise.resolve({} as CryptoKey)),
      encrypt: jest.fn(() => Promise.resolve(new Uint8Array(64).buffer))
    };

    Object.defineProperty(global, 'crypto', {
      configurable: true,
      value: {
        getRandomValues: (array: Uint8Array) => {
          array.fill(1);
          return array;
        },
        subtle
      }
    });

    Object.defineProperty(global, 'TextEncoder', {
      configurable: true,
      value: TextEncoder
    });

    Object.defineProperty(global, 'TextDecoder', {
      configurable: true,
      value: TextDecoder
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    Object.defineProperty(global, 'crypto', {
      configurable: true,
      value: originalCrypto
    });
    Object.defineProperty(global, 'TextEncoder', {
      configurable: true,
      value: originalTextEncoder
    });
    Object.defineProperty(global, 'TextDecoder', {
      configurable: true,
      value: originalTextDecoder
    });
  });

  it('emits startSession when clicking Test Call', async () => {
    const user = userEvent.setup();

    renderWithClient(<VoicePage />);

    await waitFor(() => {
      expect(mockSocket.on).toHaveBeenCalled();
    });

    await user.type(screen.getByPlaceholderText('Customer number'), '+15551231234');

    await user.click(screen.getByRole('button', { name: /test call/i }));

    expect(mockSocket.emit).toHaveBeenCalledWith(
      'startSession',
      expect.objectContaining({ agentId: 'agent-1', phone: '+15551231234' })
    );
  });

  it('submits encrypted Twilio credentials', async () => {
    const user = userEvent.setup();

    renderWithClient(<VoicePage />);

    await user.type(screen.getByPlaceholderText('ACXXXXXXXXXXXXXXXX'), 'AC1234567890');
    await user.type(screen.getByPlaceholderText('••••••••'), 'secrettoken');
    await user.type(screen.getByPlaceholderText('+15551234567'), '+15550001111');
    await user.type(screen.getByPlaceholderText('Passphrase'), 'hunter2');

    await user.click(screen.getByRole('button', { name: /save credentials/i }));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/voice/twilio',
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' }
        })
      );
    });
  });
});
