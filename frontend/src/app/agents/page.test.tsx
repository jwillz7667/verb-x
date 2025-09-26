import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import AgentsPage from './page';

jest.mock('@/components/code-editor', () => ({
  CodeEditor: (props: any) => <textarea data-testid="code-editor" {...props} />
}));

jest.mock('@tanstack/react-table', () => ({
  useReactTable: () => ({
    getHeaderGroups: () => [],
    getRowModel: () => ({ rows: [] })
  }),
  getCoreRowModel: () => ({}),
  flexRender: () => null
}), { virtual: true });

jest.mock('@codemirror/lang-json', () => ({
  json: () => ({})
}), { virtual: true });

jest.mock('@codemirror/lang-javascript', () => ({
  javascript: () => ({})
}), { virtual: true });

jest.mock('react-json-tree', () => () => null, { virtual: true });

const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: false
      }
    }
  });

describe('AgentsPage', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    const fetchMock = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>();
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (init?.method === 'POST') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ id: 'agent-123' })
        } as Response);
      }

      if (url.endsWith('/api/agents')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([])
        } as Response);
      }

      throw new Error(`Unhandled fetch request: ${url}`);
    });

    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    jest.resetAllMocks();
    global.fetch = originalFetch;
  });

  it('submits new agent payload', async () => {
    const queryClient = createQueryClient();
    const user = userEvent.setup();

    render(
      <QueryClientProvider client={queryClient}>
        <AgentsPage />
      </QueryClientProvider>
    );

    await user.click(screen.getByRole('button', { name: /new agent/i }));

    await user.type(screen.getByPlaceholderText(/Conversational Support/i), 'Support Agent');
    await user.type(screen.getByPlaceholderText(/Provide detailed instructions/i), 'Assist with customer queries.');

    await user.click(screen.getByRole('button', { name: /create agent/i }));

    await waitFor(() => {
      const fetchMock = global.fetch as jest.MockedFunction<typeof fetch>;
      const postCall = fetchMock.mock.calls.find(
        ([request, init]) =>
          (typeof request === 'string' ? request : request.toString()).endsWith('/api/agents') &&
          init?.method === 'POST'
      );

      expect(postCall).toBeDefined();
      const [, init] = postCall!;
      expect(init?.headers).toMatchObject({ 'Content-Type': 'application/json' });
      const payload = JSON.parse(String(init?.body));
      expect(payload).toMatchObject({
        name: 'Support Agent',
        instructions: 'Assist with customer queries.'
      });
    });
  });
});
