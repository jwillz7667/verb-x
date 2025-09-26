import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import TracingPage from './page';

type UseInfiniteQueryReturn = ReturnType<typeof import('@tanstack/react-query')['useInfiniteQuery']>;

const mockUseInfiniteQuery = jest.fn<UseInfiniteQueryReturn, Parameters<typeof import('@tanstack/react-query')['useInfiniteQuery']>>();

jest.mock('@tanstack/react-query', () => {
  const actual = jest.requireActual('@tanstack/react-query');
  return {
    ...actual,
    useInfiniteQuery: (...args: unknown[]) => mockUseInfiniteQuery(...(args as Parameters<typeof actual.useInfiniteQuery>))
  };
});

jest.mock('react-virtualized', () => {
  const React = require('react');

  const AutoSizer = ({ children }: { children: (size: { width: number; height: number }) => React.ReactNode }) => (
    <>{children({ width: 800, height: 600 })}</>
  );

  const InfiniteLoader = ({ children }: { children: (opts: { onRowsRendered: () => void; registerChild: (instance: unknown) => void }) => React.ReactNode }) => (
    <>{children({ onRowsRendered: () => undefined, registerChild: () => undefined })}</>
  );

  const List = React.forwardRef<HTMLDivElement, { rowRenderer: (props: { index: number; key: React.Key; style: React.CSSProperties }) => React.ReactNode; rowCount: number }>(
    ({ rowRenderer, rowCount }, ref) => {
      const setRef = (node: HTMLDivElement | null) => {
        if (typeof ref === 'function') {
          ref(node);
        } else if (ref) {
          (ref as React.MutableRefObject<HTMLDivElement | null>).current = node;
        }
      };

      return (
        <div ref={setRef}>
          {Array.from({ length: rowCount }).map((_, index) =>
            rowRenderer({ index, key: index, style: { padding: 0 } })
          )}
        </div>
      );
    }
  );

  List.displayName = 'MockList';

  return {
    __esModule: true,
    AutoSizer,
    InfiniteLoader,
    List
  };
});

jest.mock('recharts', () => {
  const React = require('react');
  const Placeholder = ({ children }: { children?: React.ReactNode }) => <div data-testid="chart">{children}</div>;
  return {
    __esModule: true,
    ResponsiveContainer: Placeholder,
    BarChart: Placeholder,
    XAxis: Placeholder,
    YAxis: Placeholder,
    Tooltip: Placeholder,
    CartesianGrid: Placeholder,
    Bar: Placeholder
  };
});

describe('TracingPage', () => {
  const fetchNextPage = jest.fn();
  const refetch = jest.fn();
  const renderWithClient = (ui: React.ReactElement) => {
    const queryClient = new QueryClient();
    return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    fetchNextPage.mockResolvedValue(undefined);
    refetch.mockResolvedValue(undefined);
    mockUseInfiniteQuery.mockReturnValue({
      data: {
        pages: [
          {
            traces: [
              {
                id: 'trace-1',
                runId: 'run-123',
                agentId: 'agent-42',
                userId: 'user-1',
                createdAt: new Date('2024-01-01T10:00:00Z').toISOString(),
                logs: [
                  { timestamp: new Date('2024-01-01T10:00:00Z').toISOString(), step: 'Start', durationMs: 120 },
                  { timestamp: new Date('2024-01-01T10:00:05Z').toISOString(), step: 'Tool Call', durationMs: 350 }
                ]
              }
            ]
          }
        ]
      },
      fetchNextPage,
      hasNextPage: false,
      isFetchingNextPage: false,
      status: 'success',
      refetch
    } as unknown as UseInfiniteQueryReturn);
  });

  it('renders trace rows with chart placeholder', () => {
    renderWithClient(<TracingPage />);

    expect(screen.getByText(/run-123/i)).toBeInTheDocument();
    expect(screen.getAllByTestId('chart').length).toBeGreaterThan(0);
  });

  it('submits filters and triggers refetch', async () => {
    const user = userEvent.setup();
    renderWithClient(<TracingPage />);

    await user.type(screen.getByPlaceholderText(/agent id/i), 'agent-1');
    await user.type(screen.getByPlaceholderText(/run id/i), 'run-1');
    await user.click(screen.getByRole('button', { name: /apply/i }));

    expect(refetch).toHaveBeenCalled();
  });
});
