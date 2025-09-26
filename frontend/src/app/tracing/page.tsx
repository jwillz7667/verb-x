'use client';

import { useCallback, useMemo, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AutoSizer, InfiniteLoader, List, type Index } from 'react-virtualized';
import {
  ResponsiveContainer,
  BarChart,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Bar
} from 'recharts';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

interface TraceLog {
  timestamp: string;
  step: string;
  durationMs?: number;
  data?: Record<string, unknown>;
}

interface TraceRecord {
  id: string;
  runId: string;
  agentId: string;
  userId: string;
  createdAt: string;
  logs: TraceLog[];
}

interface TracePageResponse {
  traces: TraceRecord[];
  hasMore: boolean;
  nextCursor?: number;
  page: number;
}

const filterSchema = z.object({
  agentId: z.string().optional().default(''),
  runId: z.string().optional().default(''),
  search: z.string().optional().default('')
});

type FilterFormValues = z.infer<typeof filterSchema>;

const fetchTraces = async (
  page: number,
  filters: FilterFormValues
): Promise<TracePageResponse> => {
  const params = new URLSearchParams({ page: String(page) });
  if (filters.agentId) {
    params.set('agentId', filters.agentId);
  }
  if (filters.runId) {
    params.set('runId', filters.runId);
  }
  if (filters.search) {
    params.set('search', filters.search);
  }

  const response = await fetch(`/api/traces?${params.toString()}`, {
    cache: 'no-store'
  });

  if (!response.ok) {
    throw new Error('Failed to load traces');
  }

  return response.json();
};

export default function TracingPage() {
  const [filters, setFilters] = useState<FilterFormValues>({
    agentId: '',
    runId: '',
    search: ''
  });

  const formMethods = useForm<FilterFormValues>({
    resolver: zodResolver(filterSchema),
    defaultValues: filters
  });

  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, status, refetch } = useInfiniteQuery({
    queryKey: ['traces', filters],
    queryFn: ({ pageParam = 0 }) => fetchTraces(pageParam, filters),
    getNextPageParam: (lastPage) => (lastPage.hasMore ? (lastPage.nextCursor ?? lastPage.page + 1) : undefined),
    initialPageParam: 0
  });

  const traces = useMemo(() => data?.pages.flatMap((page) => page.traces) ?? [], [data]);

  const isRowLoaded = useCallback(
    ({ index }: Index) => index < traces.length,
    [traces.length]
  );

  const loadMoreRows = useCallback(async () => {
    if (hasNextPage && !isFetchingNextPage) {
      await fetchNextPage();
    }
  }, [fetchNextPage, hasNextPage, isFetchingNextPage]);

  const handleSubmitFilters = formMethods.handleSubmit(async (values) => {
    setFilters(values);
    await refetch({ refetchPage: (_page, idx) => idx === 0 });
  });

  const rowRenderer = useCallback<NonNullable<Parameters<typeof List>[0]['rowRenderer']>>(
    ({ index, key, style }) => {
      const trace = traces[index];
      if (!trace) {
        return (
          <div key={key} style={{ ...style, padding: '1rem', color: '#94a3b8' }}>
            Loading trace…
          </div>
        );
      }

      return (
        <div key={key} style={{ ...style, padding: '0.75rem' }}>
          <TraceCard trace={trace} />
        </div>
      );
    },
    [traces]
  );

  return (
    <main style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', padding: '2rem' }}>
      <section>
        <form
          onSubmit={handleSubmitFilters}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '1rem'
          }}
        >
          <label style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <span style={{ fontWeight: 600 }}>Agent ID</span>
            <Input placeholder="agent id" {...formMethods.register('agentId')} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <span style={{ fontWeight: 600 }}>Run ID</span>
            <Input placeholder="run id" {...formMethods.register('runId')} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <span style={{ fontWeight: 600 }}>Search</span>
            <Input placeholder="Search logs…" {...formMethods.register('search')} />
          </label>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: '0.75rem' }}>
            <Button type="submit">Apply</Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                formMethods.reset({ agentId: '', runId: '', search: '' });
                setFilters({ agentId: '', runId: '', search: '' });
                refetch({ refetchPage: (_page, idx) => idx === 0 }).catch((error) =>
                  console.error('Trace refetch failed', error)
                );
              }}
            >
              Reset
            </Button>
          </div>
        </form>
      </section>

      <section style={{ height: 'calc(100vh - 320px)' }}>
        <Card style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
          <header style={{ padding: '1rem 1.25rem', borderBottom: '1px solid #e2e8f0' }}>
            <h2 style={{ fontSize: '1.2rem', fontWeight: 700 }}>Trace Explorer</h2>
            <p style={{ color: '#94a3b8', fontSize: '0.9rem', marginTop: '0.35rem' }}>
              Inspect execution logs, durations, and guardrail outcomes.
            </p>
          </header>
          <div style={{ flex: 1, minHeight: 0 }}>
            {status === 'pending' ? (
              <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>Loading traces…</div>
            ) : (
              <AutoSizer>
                {({ width, height }) => (
                  <InfiniteLoader
                    isRowLoaded={isRowLoaded}
                    loadMoreRows={loadMoreRows}
                    rowCount={hasNextPage ? traces.length + 1 : traces.length}
                  >
                    {({ onRowsRendered, registerChild }) => (
                      <List
                        width={width}
                        height={height}
                        onRowsRendered={onRowsRendered}
                        ref={registerChild}
                        rowRenderer={rowRenderer}
                        rowHeight={360}
                        rowCount={hasNextPage ? traces.length + 1 : traces.length}
                      />
                    )}
                  </InfiniteLoader>
                )}
              </AutoSizer>
            )}
          </div>
        </Card>
      </section>
    </main>
  );
}

function TraceCard({ trace }: { trace: TraceRecord }) {
  const chartData = useMemo(() => {
    return trace.logs.map((log, index) => ({
      timestamp: new Date(log.timestamp).getTime(),
      label: log.step || `Step ${index + 1}`,
      duration: log.durationMs ?? (log.data?.durationMs as number | undefined) ?? 0
    }));
  }, [trace.logs]);

  const totalDuration = useMemo(
    () => chartData.reduce((accumulator, entry) => accumulator + entry.duration, 0),
    [chartData]
  );

  return (
    <Card style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <strong style={{ fontSize: '1rem' }}>Run {trace.runId}</strong>
          <span style={{ color: '#64748b', fontSize: '0.85rem' }}>
            Agent {trace.agentId} · {new Date(trace.createdAt).toLocaleString()}
          </span>
        </div>
        <span style={{ color: '#2563eb', fontWeight: 600 }}>{totalDuration} ms</span>
      </header>
      <div style={{ height: 240 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} margin={{ top: 12, bottom: 12, left: 12, right: 12 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis
              type="number"
              dataKey="timestamp"
              scale="time"
              tickFormatter={(value) => new Date(value).toLocaleTimeString()}
              domain={['auto', 'auto']}
            />
            <YAxis
              dataKey="duration"
              tickFormatter={(value) => `${value}ms`}
              width={80}
              allowDecimals={false}
            />
            <Tooltip
              labelFormatter={(value) => new Date(value as number).toLocaleString()}
              formatter={(value: number, _name, { payload }) => [
                `${value} ms`,
                (payload as { label: string }).label
              ]}
            />
            <Bar dataKey="duration" name="Duration" fill="#6366f1" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details>
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>View raw logs</summary>
        <Textarea
          readOnly
          rows={6}
          value={JSON.stringify(trace.logs, null, 2)}
          style={{ marginTop: '0.75rem' }}
        />
      </details>
    </Card>
  );
}
