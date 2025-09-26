'use client';

import { useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Card } from '@/components/ui/card';

type StatsResponse = {
  agentCount: number;
  runCount: number;
  failureRate: number;
};

type RunRow = {
  id: string;
  agent: string;
  status: 'success' | 'failed';
  startedAt: string;
};

const fetchStats = async (): Promise<StatsResponse> => {
  const response = await fetch('/api/stats', {
    cache: 'no-store'
  });

  if (!response.ok) {
    throw new Error('Failed to load dashboard metrics');
  }

  return response.json();
};

const fetchRuns = async (): Promise<RunRow[]> => {
  const response = await fetch('/api/runs', {
    cache: 'no-store'
  });

  if (!response.ok) {
    throw new Error('Failed to load recent runs');
  }

  return response.json();
};

export default function Dashboard() {
  const queryClient = useQueryClient();

  const statsQuery = useQuery({
    queryKey: ['stats'],
    queryFn: fetchStats
  });

  const runsQuery = useQuery({
    queryKey: ['recentRuns'],
    queryFn: fetchRuns
  });

  const acknowledgeMutation = useMutation({
    mutationFn: async (runId: string) => {
      const response = await fetch(`/api/runs/${runId}/acknowledge`, {
        method: 'POST'
      });

      if (!response.ok) {
        throw new Error('Unable to acknowledge run');
      }

      return response.json();
    },
    onMutate: async (runId) => {
      await queryClient.cancelQueries({ queryKey: ['recentRuns'] });
      const previousRuns = queryClient.getQueryData<RunRow[]>(['recentRuns']);
      if (previousRuns) {
        const optimisticRuns = previousRuns.map((run) =>
          run.id === runId ? { ...run, status: 'success' as const } : run
        );
        queryClient.setQueryData(['recentRuns'], optimisticRuns);
      }
      return { previousRuns };
    },
    onError: (_error, _runId, context) => {
      if (context?.previousRuns) {
        queryClient.setQueryData(['recentRuns'], context.previousRuns);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['recentRuns'] });
    }
  });

  const runs = runsQuery.data ?? [];
  const stats = statsQuery.data ?? { agentCount: 0, runCount: 0, failureRate: 0 };
  const failurePercent = useMemo(() => Math.round(stats.failureRate * 100), [stats.failureRate]);

  return (
    <main style={{ padding: '2.5rem 2rem', display: 'flex', flexDirection: 'column', gap: '2rem' }}>
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.5rem' }}>
        <Card>
          <h2 style={{ fontSize: '0.95rem', fontWeight: 500, color: '#475569' }}>Active Agents</h2>
          <p style={{ fontSize: '2rem', fontWeight: 700, marginTop: '0.25rem' }}>{stats.agentCount}</p>
        </Card>
        <Card>
          <h2 style={{ fontSize: '0.95rem', fontWeight: 500, color: '#475569' }}>Runs (24h)</h2>
          <p style={{ fontSize: '2rem', fontWeight: 700, marginTop: '0.25rem' }}>{stats.runCount}</p>
        </Card>
        <Card>
          <h2 style={{ fontSize: '0.95rem', fontWeight: 500, color: '#475569' }}>Failure Rate</h2>
          <p style={{ fontSize: '2rem', fontWeight: 700, marginTop: '0.25rem' }}>{failurePercent}%</p>
        </Card>
      </section>
      <section>
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 600 }}>Recent Runs</h2>
          <span style={{ color: '#94a3b8' }}>/* TanStack Table for recent runs will mount here */</span>
        </header>
        <div style={{ border: '1px solid #e2e8f0', borderRadius: '0.75rem', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead style={{ backgroundColor: '#f1f5f9' }}>
              <tr>
                <th style={{ textAlign: 'left', padding: '0.75rem 1rem', fontWeight: 600 }}>Run ID</th>
                <th style={{ textAlign: 'left', padding: '0.75rem 1rem', fontWeight: 600 }}>Agent</th>
                <th style={{ textAlign: 'left', padding: '0.75rem 1rem', fontWeight: 600 }}>Status</th>
                <th style={{ textAlign: 'left', padding: '0.75rem 1rem', fontWeight: 600 }}>Started</th>
                <th style={{ textAlign: 'left', padding: '0.75rem 1rem', fontWeight: 600 }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {runs.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b' }}>
                    {runsQuery.isLoading ? 'Loading runs…' : 'No runs recorded yet.'}
                  </td>
                </tr>
              ) : (
                runs.map((run) => (
                  <tr key={run.id} style={{ borderTop: '1px solid #e2e8f0' }}>
                    <td style={{ padding: '0.75rem 1rem' }}>{run.id}</td>
                    <td style={{ padding: '0.75rem 1rem' }}>{run.agent}</td>
                    <td style={{ padding: '0.75rem 1rem' }}>{run.status}</td>
                    <td style={{ padding: '0.75rem 1rem' }}>{new Date(run.startedAt).toLocaleTimeString()}</td>
                    <td style={{ padding: '0.75rem 1rem' }}>
                      {run.status === 'failed' ? (
                        <button
                          type="button"
                          onClick={() => acknowledgeMutation.mutate(run.id)}
                          style={{
                            backgroundColor: '#fef3c7',
                            color: '#92400e',
                            border: '1px solid #f59e0b',
                            borderRadius: '0.375rem',
                            padding: '0.35rem 0.75rem',
                            cursor: 'pointer'
                          }}
                        >
                          Acknowledge
                        </button>
                      ) : (
                        <span style={{ color: '#22c55e', fontWeight: 500 }}>Healthy</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
